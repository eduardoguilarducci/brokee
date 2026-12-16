import assert from "node:assert/strict";
import type {
  CatalogLesson,
  LessonBundle,
  PutCatalogLessonInput,
  VoiceeClient,
} from "../api/client";
import type { LessonSyncState } from "../lessons/schema";
import {
  cloudLessonIsNewer,
  deleteLessonCloudFirst,
  putLessonCloudFirst,
  reconcileLessonsFromCloud,
  type LocalLessonCache,
} from "./lessonCatalogSync";

const cloud: CatalogLesson = {
  id: "lesson-1",
  title: "Quote",
  status: "captured",
  surfaces: ["navigator"],
  startedAt: "2026-03-01T00:00:00.000Z",
  stoppedAt: "2026-03-01T00:01:00.000Z",
  durationMs: 60_000,
  stepCount: 2,
  frameCount: 1,
  updatedAt: "2026-03-01T00:02:00.000Z",
  revision: 3,
};

assert.equal(cloudLessonIsNewer(cloud, null), true);
assert.equal(cloudLessonIsNewer(cloud, { revision: 2, syncedAt: "2026-02-01T00:00:00.000Z", pending: false }), true);
assert.equal(cloudLessonIsNewer(cloud, { revision: 3, syncedAt: "2026-04-01T00:00:00.000Z", pending: false }), false);
assert.equal(cloudLessonIsNewer(cloud, { revision: 3, syncedAt: "2026-03-01T00:02:00.000Z", pending: true }), true);

function bundleFor(cat: CatalogLesson): LessonBundle {
  return {
    catalog: cat,
    trace: { version: 1, id: cat.id },
    events: "",
    lesson: { version: 1, lessonId: cat.id, title: cat.title, summary: "", steps: [], params: [], stats: { eventCount: 0, stepCount: 0, frameCount: 0 } },
    frames: cat.frameCount > 0 ? ["0000-before.webp"] : [],
  };
}

async function testReconcileAddUpdateDelete() {
  const cacheStore = new Map<string, { sync: LessonSyncState; bundle?: LessonBundle }>();
  cacheStore.set("lesson-keep", {
    sync: { revision: 1, syncedAt: "2026-01-01T00:00:00.000Z", pending: false },
  });
  cacheStore.set("lesson-gone", {
    sync: { revision: 1, syncedAt: "2026-01-01T00:00:00.000Z", pending: false },
  });

  const cloudLessons: CatalogLesson[] = [
    { ...cloud, id: "lesson-keep", title: "Keep", revision: 2, updatedAt: "2026-06-01T00:00:00.000Z", frameCount: 0 },
    { ...cloud, id: "lesson-new", title: "New", revision: 1, updatedAt: "2026-06-01T00:00:00.000Z", frameCount: 0 },
  ];

  const client = {
    listLessons: async () => ({ lessons: cloudLessons }),
    getLesson: async (id: string) => {
      const cat = cloudLessons.find((l) => l.id === id);
      if (!cat) throw new Error("missing");
      return bundleFor(cat);
    },
    getLessonFrame: async () => new Uint8Array(),
  } as unknown as VoiceeClient;

  const cache: LocalLessonCache = {
    listCached: async () =>
      [...cacheStore.entries()].map(([id, row]) => ({ id, sync: row.sync })),
    readSync: async (id) => cacheStore.get(id)?.sync ?? null,
    writeBundle: async (b, sync) => {
      cacheStore.set(b.catalog.id, { sync, bundle: b });
    },
    writeFrame: async () => {},
    deleteCached: async (id) => {
      cacheStore.delete(id);
    },
  };

  const result = await reconcileLessonsFromCloud(client, cache);
  assert.equal(result.length, 2);
  assert.ok(cacheStore.has("lesson-keep"));
  assert.ok(cacheStore.has("lesson-new"));
  assert.ok(!cacheStore.has("lesson-gone"), "stale cache deleted");
  assert.equal(cacheStore.get("lesson-keep")?.sync.revision, 2);
}

async function testReconcileKeepsPendingLocalWhenHubEmpty() {
  const cacheStore = new Map<string, { sync: LessonSyncState }>();
  cacheStore.set("lesson-pending", {
    sync: { revision: 0, syncedAt: "2026-06-01T00:00:00.000Z", pending: true },
  });

  const client = {
    listLessons: async () => ({ lessons: [] as CatalogLesson[] }),
    getLesson: async () => {
      throw new Error("should not download");
    },
    getLessonFrame: async () => new Uint8Array(),
  } as unknown as VoiceeClient;

  const cache: LocalLessonCache = {
    listCached: async () =>
      [...cacheStore.entries()].map(([id, row]) => ({ id, sync: row.sync })),
    readSync: async (id) => cacheStore.get(id)?.sync ?? null,
    writeBundle: async () => {},
    writeFrame: async () => {},
    deleteCached: async (id) => {
      cacheStore.delete(id);
    },
    listPendingUploads: async () => [
      {
        id: "lesson-pending",
        input: {
          title: "Pending local",
          status: "captured",
          surfaces: ["desktop"],
          startedAt: "2026-06-01T00:00:00.000Z",
          stoppedAt: "2026-06-01T00:01:00.000Z",
          durationMs: 60_000,
          stepCount: 2,
          frameCount: 4,
          trace: { version: 1, id: "lesson-pending" },
          events: "",
          lesson: { version: 1, lessonId: "lesson-pending" },
        },
        frames: [],
      },
    ],
  };

  const result = await reconcileLessonsFromCloud(client, cache);
  assert.equal(result.length, 1);
  assert.equal(result[0]?.id, "lesson-pending");
  assert.equal(result[0]?.title, "Pending local");
  assert.ok(cacheStore.has("lesson-pending"), "pending local must stay on disk");
}

async function testPutAndDeleteCloudFirst() {
  const cacheStore = new Map<string, { sync: LessonSyncState }>();
  let hub: CatalogLesson | null = null;
  const input: PutCatalogLessonInput = {
    title: "Quote",
    status: "captured",
    surfaces: ["navigator"],
    startedAt: "2026-03-01T00:00:00.000Z",
    stoppedAt: "2026-03-01T00:01:00.000Z",
    durationMs: 60_000,
    stepCount: 1,
    frameCount: 0,
    trace: { version: 1, id: "lesson-x" },
    events: "",
    lesson: { version: 1, lessonId: "lesson-x" },
  };

  const client = {
    putLesson: async (id: string, body: PutCatalogLessonInput) => {
      hub = {
        id,
        title: body.title,
        status: body.status,
        surfaces: body.surfaces,
        startedAt: body.startedAt,
        stoppedAt: body.stoppedAt ?? null,
        durationMs: body.durationMs,
        stepCount: body.stepCount,
        frameCount: body.frameCount,
        updatedAt: "2026-03-08T00:00:00.000Z",
        revision: (hub?.revision ?? 0) + 1,
      };
      return hub;
    },
    putLessonFrame: async () => hub!,
    getLesson: async () => bundleFor(hub!),
    deleteLesson: async (lessonId: string) => {
      assert.equal(lessonId, "lesson-x");
      hub = null;
    },
  } as unknown as VoiceeClient;

  const cache: LocalLessonCache = {
    listCached: async () => [...cacheStore.entries()].map(([id, row]) => ({ id, sync: row.sync })),
    readSync: async (id) => cacheStore.get(id)?.sync ?? null,
    writeBundle: async (b, sync) => {
      cacheStore.set(b.catalog.id, { sync });
    },
    writeFrame: async () => {},
    deleteCached: async (id) => {
      cacheStore.delete(id);
    },
    markSynced: async (id, revision) => {
      cacheStore.set(id, { sync: { revision, syncedAt: "2026-03-08T00:00:00.000Z", pending: false } });
    },
  };

  const saved = await putLessonCloudFirst(client, cache, "lesson-x", input);
  assert.equal(saved.revision, 1);
  assert.ok(cacheStore.has("lesson-x"));
  assert.ok(hub);

  await deleteLessonCloudFirst(client, cache, "lesson-x");
  assert.equal(hub, null);
  assert.ok(!cacheStore.has("lesson-x"));
}

await testReconcileAddUpdateDelete();
await testReconcileKeepsPendingLocalWhenHubEmpty();
await testPutAndDeleteCloudFirst();
console.log("lessonCatalogSync.test.ts: ok");
