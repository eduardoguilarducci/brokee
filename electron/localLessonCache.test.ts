/**
 * Smoke for FS lesson cache helpers (Node-only).
 */
import assert from "node:assert/strict";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createFsLessonCache, markLessonPending, stopResultToPutInput } from "./localLessonCache";
import type { LessonStopResult } from "./lessonRecorder";

const shared = mkdtempSync(join(tmpdir(), "voicee-lesson-cache-"));

const stopped: LessonStopResult = {
  lessonId: "lesson-smoke",
  title: "Smoke lesson",
  lesson: {
    version: 1,
    lessonId: "lesson-smoke",
    title: "Smoke lesson",
    summary: "",
    steps: [],
    params: [],
    stats: { stepCount: 0, eventCount: 0, frameCount: 0 },
  },
  trace: {
    version: 1,
    id: "lesson-smoke",
    title: "Smoke lesson",
    startedAt: 1,
    stoppedAt: 2,
    durationMs: 1,
    platform: "darwin",
    appVersion: "0.1.0",
    maxDurationMs: 600_000,
    surfaces: ["desktop"],
  },
  eventsJsonl: "",
  frameNames: [],
  spoolDir: join(shared, "lessons", "lesson-smoke"),
  skill: {
    version: 1,
    id: "skill-lesson-smoke",
    lessonId: "lesson-smoke",
    name: "Smoke lesson",
    description: "Smoke lesson",
    surfaces: ["desktop"],
    mode: "adaptive",
    params: [],
    preconditions: [],
    steps: [],
    success: "Done",
    status: "draft",
  },
  skillMarkdown: "---\nname: skill-lesson-smoke\ndescription: Smoke lesson\n---\n",
};

const input = stopResultToPutInput(stopped);
assert.equal(input.title, "Smoke lesson");
assert.equal(input.status, "captured");
assert.equal(input.stepCount, 0);

markLessonPending(shared, stopped);
const cache = createFsLessonCache(shared);
const pending = await cache.listPendingUploads!();
assert.equal(pending.length, 1);
assert.equal(pending[0]?.id, "lesson-smoke");

await cache.markSynced!("lesson-smoke", 3);
const after = await cache.listPendingUploads!();
assert.equal(after.length, 0);

rmSync(shared, { recursive: true, force: true });
console.log("localLessonCache.test.ts: ok");
