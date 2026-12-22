/** Wires workday recording into Amor: Keychain, menu bar item, IPC, saving. */
import { Menu, nativeImage, safeStorage, Tray, type IpcMain } from "electron";
import { randomUUID } from "node:crypto";
import { join } from "node:path";
import type { EffectiveLlmConfig } from "../src/lessons/modelSettings";
import { buildLearnedLesson, LEARNED_PREFIX, stepText, where } from "../src/watch/learned";
import type { LearnedWorkflow } from "../src/watch/types";
import type { LessonStopResult } from "./lessonRecorder";
import { MacWorkdayCapture } from "./workdayCapture";
import { WorkdayRecorder, type WatchStatus } from "./workdayRecorder";

/** What the Lessons screen shows for one learned workflow. */
export type LearnedView = {
  id: string;
  title: string;
  description: string;
  runs: number;
  days: number;
  minutesTotal: number;
  medianSeconds: number;
  confidence: LearnedWorkflow["confidence"];
  looksLikeWork: boolean | null;
  steps: Array<{ text: string; where: string; stop: boolean }>;
  inputs: Array<{ name: string; alwaysSame: boolean }>;
  frames: string[];
  /** False when its first step already saves or sends, so nothing is left to automate. */
  canSave: boolean;
};

export class WorkdayService {
  static readonly channels = [
    "watch:status",
    "watch:start",
    "watch:pause",
    "watch:resume",
    "watch:learn",
    "watch:learned",
    "watch:dismiss",
    "watch:save",
    "watch:frame",
    "watch:set-private-apps",
    "watch:delete-raw",
    "watch:delete-all",
  ];

  readonly #recorder: WorkdayRecorder;
  readonly #opts: ConstructorParameters<typeof WorkdayService>[0];
  readonly #timer: ReturnType<typeof setInterval>;
  #tray: Tray | null = null;

  constructor(opts: {
    root: string;
    lessonsRoot: string;
    model: () => EffectiveLlmConfig | null;
    saveLesson: (stopped: LessonStopResult) => Promise<{ ok: boolean; error?: string }>;
    lessonRecording: () => boolean;
    emit: (status: WatchStatus) => void;
  }) {
    this.#opts = opts;
    this.#recorder = new WorkdayRecorder({
      root: opts.root,
      source: new MacWorkdayCapture(),
      box: {
        available: () => safeStorage.isEncryptionAvailable(),
        seal: (plain) => safeStorage.encryptString(plain),
        open: (sealed) => safeStorage.decryptString(sealed),
      },
      onChange: () => queueMicrotask(() => this.#changed()),
    });
    this.#recorder.resumeAfterLaunch();
    this.#timer = setInterval(() => {
      // A lesson that hit its time limit stops by itself.
      if (!opts.lessonRecording()) this.#recorder.release("lesson");
      this.#recorder.tick();
    }, 60_000);
  }

  hold(reason: string): void {
    this.#recorder.hold(reason);
  }

  release(reason: string): void {
    this.#recorder.release(reason);
  }

  shutdown(): void {
    clearInterval(this.#timer);
    this.#recorder.shutdown();
  }

  static registerIpc(ipc: IpcMain, get: () => WorkdayService | null): void {
    const on = <I>(channel: string, fn: (s: WorkdayService, input: I) => unknown) =>
      ipc.handle(channel, async (_evt, input: I) => {
        const s = get();
        if (!s) throw new Error("Workday learning is still starting. Try again in a moment.");
        return fn(s, input);
      });
    on("watch:status", (s) => s.#recorder.status());
    on("watch:start", (s) => s.#recorder.start());
    on("watch:pause", (s) => s.#recorder.pause());
    on("watch:resume", (s) => s.#recorder.resume());
    on("watch:learn", async (s) => (await s.#recorder.learn(s.#opts.model())).map(toView));
    on("watch:learned", (s) => s.#recorder.learned().map(toView));
    on<{ id?: string }>("watch:dismiss", (s, i) => s.#recorder.dismiss(String(i?.id ?? "")).map(toView));
    on<{ id?: string; title?: string }>("watch:save", (s, i) => s.#save(String(i?.id ?? ""), i?.title));
    on<{ name?: string }>("watch:frame", (s, i) => {
      const jpeg = s.#recorder.frame(String(i?.name ?? ""));
      return jpeg ? `data:image/jpeg;base64,${jpeg.toString("base64")}` : null;
    });
    on<{ apps?: unknown }>("watch:set-private-apps", (s, i) =>
      s.#recorder.setPrivateApps(Array.isArray(i?.apps) ? i.apps.filter((x): x is string => typeof x === "string") : []),
    );
    on("watch:delete-raw", (s) => s.#recorder.deleteRaw());
    on("watch:delete-all", (s) => s.#recorder.deleteAll());
  }

  async #save(id: string, title?: string): Promise<{ lessonId: string; pending: boolean; learned: LearnedView[] }> {
    const w = this.#recorder.learned().find((x) => x.id === id);
    if (!w) throw new Error("That workflow is no longer in the list.");
    if (!toView(w).canSave) throw new Error("Its first step already saves or sends something, so there is nothing for Amor to do before you.");
    const lessonId = `${LEARNED_PREFIX}${randomUUID().slice(0, 8)}`;
    const name = title?.trim().slice(0, 120) || w.title;
    const built = buildLearnedLesson(w, { lessonId, title: name, now: Date.now() });
    const saved = await this.#opts.saveLesson({
      lessonId,
      title: name,
      lesson: built.lesson,
      trace: built.trace,
      eventsJsonl: built.events.map((e) => JSON.stringify(e)).join("\n") + "\n",
      frameNames: [],
      spoolDir: join(this.#opts.lessonsRoot, lessonId),
      skill: built.skill,
      skillMarkdown: built.skillMarkdown,
    });
    return { lessonId, pending: !saved.ok, learned: this.#recorder.dismiss(id).map(toView) };
  }

  #changed(): void {
    const status = this.#recorder.status();
    this.#opts.emit(status);
    this.#updateTray(status);
  }

  /** Recording is never invisible: it shows in the menu bar, with a way to pause it. */
  #updateTray(s: WatchStatus): void {
    if (s.phase !== "recording" && s.phase !== "paused") {
      this.#tray?.destroy();
      this.#tray = null;
      return;
    }
    const on = s.phase === "recording" && !s.held;
    this.#tray ??= new Tray(nativeImage.createEmpty());
    this.#tray.setTitle(on ? "● Amor is recording" : "Amor paused");
    this.#tray.setContextMenu(
      Menu.buildFromTemplate([
        { label: `Learning from your work, day ${Math.max(1, s.day)} of ${s.targetDays}`, enabled: false },
        { type: "separator" },
        s.phase === "recording"
          ? { label: "Pause recording", click: () => this.#recorder.pause() }
          : { label: "Resume recording", click: () => this.#try(() => this.#recorder.resume()) },
        { label: "Stop recording", click: () => this.#recorder.end() },
      ]),
    );
  }

  #try(fn: () => unknown): void {
    try {
      fn();
    } catch (err) {
      console.warn("[watch]", err);
    }
  }
}

function toView(w: LearnedWorkflow): LearnedView {
  return {
    id: w.id,
    title: w.title,
    description: w.description,
    runs: w.runs,
    days: w.days,
    minutesTotal: w.minutesTotal,
    medianSeconds: w.medianSeconds,
    confidence: w.confidence,
    looksLikeWork: w.looksLikeWork,
    steps: w.steps.map((s) => ({ text: stepText(s, w), where: where(s), stop: s.consequential })),
    inputs: w.params.filter((p) => !p.secret).map((p) => ({ name: p.name, alwaysSame: p.alwaysSame })),
    frames: w.frames.slice(0, 12),
    canSave: !w.steps[0]?.consequential,
  };
}
