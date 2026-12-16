/**
 * Filesystem LocalLessonCache under ~/OpenBot/Shared/lessons/<id>.
 */

import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import type {
  CatalogLesson,
  LessonBundle,
  PutCatalogLessonInput,
} from "../src/api/client";
import type { LessonSyncState } from "../src/lessons/schema";
import type { LocalLessonCache } from "../src/state/lessonCatalogSync";
import type { LessonStopResult } from "./lessonRecorder";

function lessonsRoot(sharedRoot: string): string {
  return join(sharedRoot, "lessons");
}

function lessonRoot(sharedRoot: string, id: string): string {
  return join(lessonsRoot(sharedRoot), id);
}

function ensureDir(dir: string): void {
  mkdirSync(dir, { recursive: true });
}

function readJson<T>(path: string): T | null {
  try {
    return JSON.parse(readFileSync(path, "utf8")) as T;
  } catch {
    return null;
  }
}

function writeJson(path: string, value: unknown): void {
  writeFileSync(path, JSON.stringify(value, null, 2) + "\n");
}

function readSyncState(dir: string): LessonSyncState | null {
  return readJson<LessonSyncState>(join(dir, "sync.json"));
}

function listFrameNames(dir: string): string[] {
  const framesDir = join(dir, "frames");
  if (!existsSync(framesDir)) return [];
  return readdirSync(framesDir).filter((n) => n.endsWith(".png") || n.endsWith(".webp"));
}

export function stopResultToPutInput(result: LessonStopResult): PutCatalogLessonInput {
  const startedAt = new Date(result.trace.startedAt).toISOString();
  const stoppedAt = result.trace.stoppedAt
    ? new Date(result.trace.stoppedAt).toISOString()
    : null;
  return {
    title: result.title,
    status: "captured",
    surfaces: result.trace.surfaces,
    startedAt,
    stoppedAt,
    durationMs: result.trace.durationMs,
    stepCount: result.lesson.stats.stepCount,
    frameCount: result.frameNames.length,
    trace: result.trace,
    events: result.eventsJsonl,
    lesson: result.lesson,
    skill: result.skill,
    skillMarkdown: result.skillMarkdown,
  };
}

export function markLessonPending(sharedRoot: string, result: LessonStopResult): void {
  const dir = result.spoolDir;
  ensureDir(dir);
  ensureDir(join(dir, "frames"));
  writeJson(join(dir, "sync.json"), {
    revision: 0,
    syncedAt: new Date().toISOString(),
    pending: true,
  } satisfies LessonSyncState);
  const catalog: CatalogLesson = {
    id: result.lessonId,
    title: result.title,
    status: "captured",
    surfaces: result.trace.surfaces,
    startedAt: new Date(result.trace.startedAt).toISOString(),
    stoppedAt: result.trace.stoppedAt
      ? new Date(result.trace.stoppedAt).toISOString()
      : null,
    durationMs: result.trace.durationMs,
    stepCount: result.lesson.stats.stepCount,
    frameCount: result.frameNames.length,
    updatedAt: new Date().toISOString(),
    revision: 0,
  };
  writeJson(join(dir, "catalog.json"), catalog);
  writeJson(join(dir, "pending-upload.json"), stopResultToPutInput(result));
}

function readPendingUpload(dir: string, id: string): {
  id: string;
  input: PutCatalogLessonInput;
  frames: Array<{ name: string; bytes: Uint8Array }>;
} | null {
  const sync = readSyncState(dir);
  if (!sync?.pending) return null;
  const pending = readJson<PutCatalogLessonInput>(join(dir, "pending-upload.json"));
  const lesson = readJson<unknown>(join(dir, "lesson.json"));
  const trace = readJson<unknown>(join(dir, "trace.json"));
  let events = "";
  try {
    events = readFileSync(join(dir, "events.jsonl"), "utf8");
  } catch {
    events = "";
  }
  const catalog = readJson<CatalogLesson>(join(dir, "catalog.json"));
  const input: PutCatalogLessonInput =
    pending ||
    ({
      title: catalog?.title || id,
      status: catalog?.status || "captured",
      surfaces: catalog?.surfaces || ["navigator"],
      startedAt: catalog?.startedAt || new Date(0).toISOString(),
      stoppedAt: catalog?.stoppedAt ?? null,
      durationMs: catalog?.durationMs || 0,
      stepCount: catalog?.stepCount || 0,
      frameCount: catalog?.frameCount || 0,
      trace: trace || {},
      events,
      lesson: lesson || {},
    } satisfies PutCatalogLessonInput);

  const frames = listFrameNames(dir).map((name) => ({
    name,
    bytes: new Uint8Array(readFileSync(join(dir, "frames", name))),
  }));
  return { id, input, frames };
}

export function createFsLessonCache(sharedRoot: string): LocalLessonCache {
  return {
    async listCached() {
      const root = lessonsRoot(sharedRoot);
      if (!existsSync(root)) return [];
      return readdirSync(root, { withFileTypes: true })
        .filter((d) => d.isDirectory())
        .map((d) => {
          const sync = readSyncState(join(root, d.name));
          if (!sync) return null;
          return { id: d.name, sync };
        })
        .filter((row): row is { id: string; sync: LessonSyncState } => !!row);
    },

    async readSync(id) {
      return readSyncState(lessonRoot(sharedRoot, id));
    },

    async writeBundle(bundle: LessonBundle, sync: LessonSyncState) {
      const dir = lessonRoot(sharedRoot, bundle.catalog.id);
      ensureDir(dir);
      ensureDir(join(dir, "frames"));
      writeJson(join(dir, "catalog.json"), bundle.catalog);
      writeJson(join(dir, "trace.json"), bundle.trace);
      writeFileSync(join(dir, "events.jsonl"), bundle.events);
      if (bundle.narration != null) {
        writeFileSync(join(dir, "narration.jsonl"), bundle.narration);
      }
      writeJson(join(dir, "lesson.json"), bundle.lesson);
      if (bundle.skill != null) writeJson(join(dir, "skill.json"), bundle.skill);
      if (bundle.skillMarkdown != null) {
        writeFileSync(join(dir, "skill.md"), bundle.skillMarkdown);
      }
      writeJson(join(dir, "sync.json"), sync);
      if (!sync.pending && existsSync(join(dir, "pending-upload.json"))) {
        rmSync(join(dir, "pending-upload.json"), { force: true });
      }
    },

    async writeFrame(id, name, bytes) {
      const framesDir = join(lessonRoot(sharedRoot, id), "frames");
      ensureDir(framesDir);
      writeFileSync(join(framesDir, name), Buffer.from(bytes));
    },

    async deleteCached(id) {
      const dir = lessonRoot(sharedRoot, id);
      if (existsSync(dir)) {
        rmSync(dir, { recursive: true, force: true });
      }
    },

    async listPendingUploads() {
      const root = lessonsRoot(sharedRoot);
      if (!existsSync(root)) return [];
      const out: Array<{
        id: string;
        input: PutCatalogLessonInput;
        frames: Array<{ name: string; bytes: Uint8Array }>;
      }> = [];
      for (const d of readdirSync(root, { withFileTypes: true })) {
        if (!d.isDirectory()) continue;
        const pending = readPendingUpload(join(root, d.name), d.name);
        if (pending) out.push(pending);
      }
      return out;
    },

    async markSynced(id, revision) {
      const dir = lessonRoot(sharedRoot, id);
      writeJson(join(dir, "sync.json"), {
        revision,
        syncedAt: new Date().toISOString(),
        pending: false,
      } satisfies LessonSyncState);
      if (existsSync(join(dir, "pending-upload.json"))) {
        rmSync(join(dir, "pending-upload.json"), { force: true });
      }
    },

    async markPending(id) {
      const dir = lessonRoot(sharedRoot, id);
      ensureDir(dir);
      const prev = readSyncState(dir);
      writeJson(join(dir, "sync.json"), {
        revision: prev?.revision ?? 0,
        syncedAt: prev?.syncedAt || new Date().toISOString(),
        pending: true,
      } satisfies LessonSyncState);
    },
  };
}
