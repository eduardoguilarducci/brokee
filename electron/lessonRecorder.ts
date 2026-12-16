/**
 * Desktop-surface lesson capture: global input + screen frames under Shared/lessons.
 */

import {
  appendFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from "node:fs";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import {
  MAX_LESSON_DURATION_MS,
  buildLesson,
  buildMechanicalSkillArtifacts,
  frameFileName,
  redactEventForCapture,
  type AmorSkill,
  type Lesson,
  type RecEvent,
  type TraceManifest,
} from "../src/lessons/index";
import { DesktopLessonCapture } from "./desktopLessonCapture";
import { computerUseReady } from "./computerUseReady";
import { readComputerUsePrerequisites } from "./macPermissions";

export type LessonRecorderPhase = "idle" | "recording" | "stopped";

export type LessonRecorderStatus = {
  phase: LessonRecorderPhase;
  lessonId: string | null;
  title: string;
  startedAt: number | null;
  eventCount: number;
  elapsedMs: number;
};

export type LessonStopResult = {
  lessonId: string;
  title: string;
  lesson: Lesson;
  trace: TraceManifest;
  eventsJsonl: string;
  frameNames: string[];
  spoolDir: string;
  skill: AmorSkill;
  skillMarkdown: string;
};

export class LessonRecorder {
  #sharedRoot: string;
  #capture = new DesktopLessonCapture();
  #unsubCapture: (() => void) | null = null;
  #phase: LessonRecorderPhase = "idle";
  #lessonId: string | null = null;
  #title = "";
  #startedAt: number | null = null;
  #startMono = 0;
  #seq = 0;
  #events: RecEvent[] = [];
  #spoolDir: string | null = null;
  #capTimer: ReturnType<typeof setTimeout> | null = null;
  #frameNames: string[] = [];
  #lastStopResult: LessonStopResult | null = null;
  #eventQueue: Array<{ type: string; payload: Record<string, unknown> }> = [];
  #draining = false;

  constructor(sharedRoot: string) {
    this.#sharedRoot = sharedRoot;
  }

  status(): LessonRecorderStatus {
    const elapsedMs =
      this.#phase === "recording" && this.#startedAt
        ? Date.now() - this.#startedAt
        : 0;
    return {
      phase: this.#phase,
      lessonId: this.#lessonId,
      title: this.#title,
      startedAt: this.#startedAt,
      eventCount: this.#events.length,
      elapsedMs,
    };
  }

  async start(input?: { title?: string }): Promise<LessonRecorderStatus> {
    if (this.#phase === "recording") {
      throw new Error("A lesson is already recording.");
    }
    if (!computerUseReady(readComputerUsePrerequisites())) {
      throw new Error(
        "Screen Recording and Accessibility are required before starting a desktop lesson.",
      );
    }

    const id = `lesson-${randomUUID().slice(0, 8)}`;
    const title = (input?.title || "Untitled lesson").trim() || "Untitled lesson";
    const spoolDir = join(this.#sharedRoot, "lessons", id);
    mkdirSync(join(spoolDir, "frames"), { recursive: true, mode: 0o700 });

    const startedAt = Date.now();
    const trace: TraceManifest = {
      version: 1,
      id,
      title,
      startedAt,
      stoppedAt: null,
      durationMs: 0,
      platform: process.platform,
      appVersion: "0.1.0",
      maxDurationMs: MAX_LESSON_DURATION_MS,
      surfaces: ["desktop"],
    };
    writeFileSync(join(spoolDir, "trace.json"), JSON.stringify(trace, null, 2) + "\n");
    writeFileSync(join(spoolDir, "events.jsonl"), "");
    writeFileSync(
      join(spoolDir, "sync.json"),
      JSON.stringify({ revision: 0, syncedAt: null, pending: true }, null, 2) + "\n",
    );

    this.#phase = "recording";
    this.#lessonId = id;
    this.#title = title;
    this.#startedAt = startedAt;
    this.#startMono = Date.now();
    this.#seq = 0;
    this.#events = [];
    this.#spoolDir = spoolDir;
    this.#frameNames = [];
    this.#eventQueue = [];
    this.#lastStopResult = null;

    this.#unsubCapture = this.#capture.onEvent((ev) => {
      this.#eventQueue.push(ev);
      void this.#drainQueue();
    });
    try {
      this.#capture.start();
    } catch (err) {
      this.#unsubCapture?.();
      this.#unsubCapture = null;
      this.#phase = "idle";
      this.#lessonId = null;
      this.#spoolDir = null;
      throw err;
    }

    this.#capTimer = setTimeout(() => {
      void this.stop().catch(() => undefined);
    }, MAX_LESSON_DURATION_MS);

    return this.status();
  }

  async addMarker(note = "this value changes"): Promise<void> {
    if (this.#phase !== "recording") throw new Error("Not recording.");
    await this.#appendEvent("marker", "user", { note }, false);
  }

  async stop(): Promise<LessonStopResult> {
    if (this.#phase === "stopped" && this.#lastStopResult) {
      return this.#lastStopResult;
    }
    if (this.#phase !== "recording" || !this.#lessonId || !this.#spoolDir || !this.#startedAt) {
      throw new Error("Not recording.");
    }
    this.#clearTimers();
    this.#capture.stop();
    this.#unsubCapture?.();
    this.#unsubCapture = null;
    await this.#drainQueue();

    const stoppedAt = Date.now();
    const trace: TraceManifest = {
      version: 1,
      id: this.#lessonId,
      title: this.#title,
      startedAt: this.#startedAt,
      stoppedAt,
      durationMs: Math.max(0, stoppedAt - this.#startedAt),
      platform: process.platform,
      appVersion: "0.1.0",
      maxDurationMs: MAX_LESSON_DURATION_MS,
      surfaces: ["desktop"],
    };
    writeFileSync(join(this.#spoolDir, "trace.json"), JSON.stringify(trace, null, 2) + "\n");
    const lesson = buildLesson(trace, this.#events, { title: this.#title });
    writeFileSync(join(this.#spoolDir, "lesson.json"), JSON.stringify(lesson, null, 2) + "\n");
    const { skill, skillMarkdown } = buildMechanicalSkillArtifacts(lesson);
    writeFileSync(join(this.#spoolDir, "skill.json"), JSON.stringify(skill, null, 2) + "\n");
    writeFileSync(join(this.#spoolDir, "skill.md"), skillMarkdown);

    const eventsJsonl =
      this.#events.map((e) => JSON.stringify(e)).join("\n") + (this.#events.length ? "\n" : "");
    const result: LessonStopResult = {
      lessonId: this.#lessonId,
      title: this.#title,
      lesson,
      trace,
      eventsJsonl,
      frameNames: [...this.#frameNames],
      spoolDir: this.#spoolDir,
      skill,
      skillMarkdown,
    };

    this.#phase = "stopped";
    this.#lastStopResult = result;
    return result;
  }

  discardLocal(): void {
    this.#clearTimers();
    this.#capture.stop();
    this.#unsubCapture?.();
    this.#unsubCapture = null;
    const dir = this.#spoolDir;
    this.#phase = "idle";
    this.#lessonId = null;
    this.#title = "";
    this.#startedAt = null;
    this.#events = [];
    this.#spoolDir = null;
    this.#frameNames = [];
    this.#eventQueue = [];
    this.#lastStopResult = null;
    if (dir && existsSync(dir)) {
      rmSync(dir, { recursive: true, force: true });
    }
  }

  resetIdle(): void {
    this.#phase = "idle";
    this.#lessonId = null;
    this.#startedAt = null;
    this.#spoolDir = null;
    this.#lastStopResult = null;
  }

  #clearTimers(): void {
    if (this.#capTimer) {
      clearTimeout(this.#capTimer);
      this.#capTimer = null;
    }
  }

  async #drainQueue(): Promise<void> {
    if (this.#draining) return;
    this.#draining = true;
    try {
      while (this.#eventQueue.length > 0 && this.#phase === "recording") {
        const ev = this.#eventQueue.shift()!;
        const withFrames =
          ev.type === "pointer.click" ||
          ev.type === "pointer.double" ||
          ev.type === "pointer.right" ||
          ev.type === "pointer.scroll" ||
          ev.type === "text.input" ||
          ev.type === "key.press" ||
          ev.type === "app.focus";
        await this.#appendEvent(ev.type, "desktop", ev.payload, withFrames);
      }
    } finally {
      this.#draining = false;
    }
  }

  async #appendEvent(
    type: string,
    source: RecEvent["source"],
    payload: Record<string, unknown>,
    withFrames = false,
  ): Promise<void> {
    if (!this.#spoolDir || this.#phase !== "recording") return;
    const seq = this.#seq++;
    const tMs = Date.now() - this.#startMono;
    const epochMs = Date.now();
    let nextPayload = { ...payload };

    if (withFrames) {
      const before = frameFileName(seq, "before");
      const after = frameFileName(seq, "after");
      const beforeOk = await this.#captureFrame(before);
      if (beforeOk) {
        nextPayload = {
          ...nextPayload,
          beforeFrame: before,
          frame: {
            file: before,
            width: beforeOk.width,
            height: beforeOk.height,
            scale: 1,
          },
        };
        this.#frameNames.push(before);
      }
      await delay(120);
      const afterOk = await this.#captureFrame(after);
      if (afterOk) {
        nextPayload = { ...nextPayload, afterFrame: after };
        this.#frameNames.push(after);
      }
    }

    const event = redactEventForCapture({
      seq,
      tMs,
      epochMs,
      source,
      type,
      payload: nextPayload,
    });
    this.#events.push(event);
    appendFileSync(join(this.#spoolDir, "events.jsonl"), JSON.stringify(event) + "\n");
  }

  async #captureFrame(
    fileName: string,
  ): Promise<{ width: number; height: number } | null> {
    const dir = this.#spoolDir;
    if (!dir) return null;
    return this.#capture.captureFrameToFile(join(dir, "frames", fileName));
  }
}

function delay(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function readSpoolFrame(spoolDir: string, name: string): Buffer | null {
  const path = join(spoolDir, "frames", name);
  if (!existsSync(path)) return null;
  return readFileSync(path);
}
