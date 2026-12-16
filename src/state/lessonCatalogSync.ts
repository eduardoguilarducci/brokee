/**
 * Cloud lesson catalog ↔ local OpenBot Shared cache reconcile.
 * Hub owns the saved lesson; desktop cache mirrors by revision.
 */

import type {
  CatalogLesson,
  LessonBundle,
  PutCatalogLessonInput,
  VoiceeClient,
} from "../api/client";
import type { LessonSyncState } from "../lessons/schema";

export type LocalLessonCache = {
  listCached: () => Promise<Array<{ id: string; sync: LessonSyncState }>>;
  readSync: (id: string) => Promise<LessonSyncState | null>;
  writeBundle: (bundle: LessonBundle, sync: LessonSyncState) => Promise<void>;
  writeFrame: (id: string, name: string, bytes: Uint8Array) => Promise<void>;
  deleteCached: (id: string) => Promise<void>;
  /** Pending local spool ready to upload (stop-save). */
  listPendingUploads?: () => Promise<
    Array<{ id: string; input: PutCatalogLessonInput; frames: Array<{ name: string; bytes: Uint8Array }> }>
  >;
  markSynced?: (id: string, revision: number) => Promise<void>;
  markPending?: (id: string) => Promise<void>;
};

export function cloudLessonIsNewer(
  cloud: CatalogLesson,
  local: LessonSyncState | null | undefined,
): boolean {
  if (!local || local.pending) return true;
  if (cloud.revision > local.revision) return true;
  if (cloud.revision < local.revision) return false;
  if (!local.syncedAt) return true;
  const localMs = Date.parse(local.syncedAt);
  const cloudMs = Date.parse(cloud.updatedAt);
  if (Number.isNaN(localMs)) return true;
  if (Number.isNaN(cloudMs)) return cloud.revision > 0;
  return cloudMs >= localMs;
}

/**
 * Pull hub catalog into the desktop cache. Deletes cache entries gone from the hub.
 * Offline: returns the current cache list without throwing.
 */
export async function reconcileLessonsFromCloud(
  client: VoiceeClient,
  cache: LocalLessonCache,
): Promise<CatalogLesson[]> {
  let cloud: CatalogLesson[];
  try {
    cloud = (await client.listLessons()).lessons;
  } catch {
    // Hub unreachable: keep runnable local captures (titles/steps from spool).
    return mergePendingLocalLessons([], cache);
  }

  const local = await cache.listCached();
  const localById = new Map(local.map((row) => [row.id, row]));
  const cloudIds = new Set(cloud.map((c) => c.id));

  for (const entry of cloud) {
    const existing = localById.get(entry.id);
    if (existing && !cloudLessonIsNewer(entry, existing.sync)) {
      continue;
    }
    const bundle = await client.getLesson(entry.id);
    await cache.writeBundle(bundle, {
      revision: entry.revision,
      syncedAt: entry.updatedAt,
      pending: false,
    });
    for (const frameName of bundle.frames) {
      try {
        const bytes = await client.getLessonFrame(entry.id, frameName);
        await cache.writeFrame(entry.id, frameName, bytes);
      } catch {
        // Best-effort frame fill; lesson JSON still usable for review.
      }
    }
  }

  for (const row of local) {
    if (!cloudIds.has(row.id) && !row.sync.pending) {
      try {
        await cache.deleteCached(row.id);
      } catch {
        // Best-effort
      }
    }
  }

  // Hub index is empty or partial while stop-save uploads are still pending.
  // Keep those runnable locally so Run is not blank after a capture.
  return mergePendingLocalLessons(cloud, cache);
}

function catalogFromPendingUpload(
  id: string,
  input: PutCatalogLessonInput,
): CatalogLesson {
  return {
    id,
    title: input.title,
    status: input.status,
    surfaces: input.surfaces,
    startedAt: input.startedAt,
    stoppedAt: input.stoppedAt ?? null,
    durationMs: input.durationMs,
    stepCount: input.stepCount,
    frameCount: input.frameCount,
    updatedAt: new Date().toISOString(),
    revision: 0,
  };
}

async function mergePendingLocalLessons(
  cloud: CatalogLesson[],
  cache: LocalLessonCache,
): Promise<CatalogLesson[]> {
  const byId = new Map(cloud.map((entry) => [entry.id, entry]));
  const pending = (await cache.listPendingUploads?.()) ?? [];
  for (const item of pending) {
    if (!byId.has(item.id)) {
      byId.set(item.id, catalogFromPendingUpload(item.id, item.input));
    }
  }
  return [...byId.values()];
}

/** Cloud-first replace of lesson documents, then mirror into cache. */
export async function putLessonCloudFirst(
  client: VoiceeClient,
  cache: LocalLessonCache,
  id: string,
  input: PutCatalogLessonInput,
  frames: Array<{ name: string; bytes: Uint8Array }> = [],
): Promise<CatalogLesson> {
  let catalog = await client.putLesson(id, input);
  for (const frame of frames) {
    catalog = await client.putLessonFrame(id, frame.name, frame.bytes);
  }
  const bundle = await client.getLesson(id);
  await cache.writeBundle(bundle, {
    revision: catalog.revision,
    syncedAt: catalog.updatedAt,
    pending: false,
  });
  for (const frame of frames) {
    await cache.writeFrame(id, frame.name, frame.bytes);
  }
  await cache.markSynced?.(id, catalog.revision);
  return catalog;
}

/** Cloud-first delete, then drop the cache directory. */
export async function deleteLessonCloudFirst(
  client: VoiceeClient,
  cache: LocalLessonCache,
  id: string,
): Promise<void> {
  await client.deleteLesson(id);
  await cache.deleteCached(id);
}

/** Flush pending spool uploads (after offline stop). Same id; no duplicates. */
export async function flushPendingLessonUploads(
  client: VoiceeClient,
  cache: LocalLessonCache,
): Promise<void> {
  const pending = (await cache.listPendingUploads?.()) ?? [];
  for (const item of pending) {
    try {
      await putLessonCloudFirst(client, cache, item.id, item.input, item.frames);
    } catch {
      await cache.markPending?.(item.id);
    }
  }
}
