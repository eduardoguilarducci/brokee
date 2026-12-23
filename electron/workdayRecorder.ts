/**
 * Records a few days of work, then learns from it. No Electron in here: the
 * capture source, pictures, Keychain and clock are passed in, so the whole life
 * of a recording runs in tests.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { FormModelConfig } from "../src/crm/formInterpreter";
import { classifySecretField, classifySecretText } from "../src/lessons/redact";
import { nameWorkflows } from "../src/watch/learned";
import { mineWorkflows } from "../src/watch/miner";
import type { LearnedWorkflow, WatchEvent, WatchKind } from "../src/watch/types";
import { DEFAULT_PRIVATE_APPS, isPrivateContext, placeFromUrl, shapeOf } from "../src/watch/values";
import { WatchVault, type KeyBox } from "./watchVault";

/** Days with real activity to record. A weekend in the middle doesn't count. */
export const TARGET_DAYS = 3;
/** However few of those there were, stop recording after this. */
const MAX_CALENDAR_DAYS = 7;
/** A day counts once this much happened on it. */
const ACTIVE_DAY_ACTIONS = 50;
/** Raw recording is deleted this long after recording ends, learned from or not. */
const KEEP_RAW_MS = 7 * 86_400_000;
const MAX_FRAME_BYTES = 2 * 1024 ** 3;
const FRAME_EVERY_MS = 3_000;
const DAY_MS = 86_400_000;

/** One raw action, as the capture source sees it. Lives in memory only. */
export type RawAction = {
  kind: WatchKind;
  app: string;
  window?: string | null;
  url?: string | null;
  role?: string | null;
  label?: string | null;
  key?: string;
  /** Typed text. Turned into a shape and fingerprint, then dropped. */
  text?: string;
  /** The system says this is a password field. */
  secure?: boolean;
};

export type CaptureSource = {
  /** Why recording can't start right now, or null. */
  blocked: () => string | null;
  start: (onAction: (a: RawAction) => void, isPrivate: (ctx: { app: string; window?: string | null; url?: string | null }) => boolean) => void;
  stop: () => void;
  /** JPEG of the active window only, or null. */
  picture: () => Promise<Buffer | null>;
};

export type WatchPhase = "idle" | "recording" | "paused" | "ended" | "learning" | "learned";

type State = {
  phase: WatchPhase;
  startedAt: number;
  endedAt: number | null;
  /** Actions per local day. */
  days: Record<string, number>;
  actions: number;
  frames: number;
  frameBytes: number;
  rawDeleted: boolean;
  note: string | null;
};

export type WatchStatus = {
  phase: WatchPhase;
  day: number;
  targetDays: number;
  actions: number;
  megabytes: number;
  startedAt: number | null;
  rawDeletedAt: number | null;
  rawDeleted: boolean;
  privateApps: string[];
  /** Another Amor feature is using the screen, so recording is held. */
  held: boolean;
  note: string | null;
};

const IDLE: State = { phase: "idle", startedAt: 0, endedAt: null, days: {}, actions: 0, frames: 0, frameBytes: 0, rawDeleted: false, note: null };

export class WorkdayRecorder {
  readonly #root: string;
  readonly #source: CaptureSource;
  readonly #box: KeyBox;
  readonly #now: () => number;
  readonly #onChange: () => void;
  #state: State = { ...IDLE };
  #vault: WatchVault | null = null;
  #privateApps: string[] = [...DEFAULT_PRIVATE_APPS];
  #capturing = false;
  #holds = new Set<string>();
  #lastFrameAt = 0;
  #shooting = false;
  #dirty = false;
  /** Bumped on delete, so work that was already under way can't bring data back. */
  #epoch = 0;

  constructor(opts: { root: string; source: CaptureSource; box: KeyBox; now?: () => number; onChange?: () => void }) {
    this.#root = opts.root;
    this.#source = opts.source;
    this.#box = opts.box;
    this.#now = opts.now ?? Date.now;
    this.#onChange = opts.onChange ?? (() => undefined);
    mkdirSync(this.#root, { recursive: true, mode: 0o700 });
    this.#load();
  }

  get #dir(): string {
    return join(this.#root, "current");
  }

  status(): WatchStatus {
    const s = this.#state;
    return {
      phase: s.phase,
      day: Math.min(TARGET_DAYS, Object.keys(s.days).length),
      targetDays: TARGET_DAYS,
      actions: s.actions,
      megabytes: Math.round(s.frameBytes / 1024 ** 2),
      startedAt: s.startedAt || null,
      rawDeletedAt: s.endedAt ? s.endedAt + KEEP_RAW_MS : null,
      rawDeleted: s.rawDeleted,
      privateApps: [...this.#privateApps],
      held: this.#holds.size > 0,
      note: s.note,
    };
  }

  start(): WatchStatus {
    if (this.#state.phase === "recording" || this.#state.phase === "paused" || this.#state.phase === "learning") {
      throw new Error("A recording is already under way.");
    }
    // Check before clearing the last recording, so a failed start costs nothing.
    const blocked = this.#source.blocked() ?? (this.#box.available() ? null : "This computer's secure storage isn't available, so Amor can't protect a recording.");
    if (blocked) throw new Error(blocked);
    this.deleteAll();
    this.#vault = WatchVault.create(this.#dir, this.#box);
    this.#set({ ...IDLE, days: {}, phase: "recording", startedAt: this.#now() });
    try {
      this.#syncCapture();
    } catch (err) {
      this.deleteAll();
      throw err;
    }
    return this.status();
  }

  pause(): WatchStatus {
    if (this.#state.phase === "recording") this.#set({ phase: "paused" });
    this.#syncCapture();
    return this.status();
  }

  resume(): WatchStatus {
    if (this.#state.phase !== "paused") return this.status();
    this.#set({ phase: "recording", note: null });
    try {
      this.#syncCapture();
    } catch (err) {
      this.#set({ phase: "paused" });
      throw err;
    }
    return this.status();
  }

  /** Pick up after Amor was restarted. A failure leaves it paused, not lost. */
  resumeAfterLaunch(): void {
    try {
      this.tick();
      this.#syncCapture();
    } catch (err) {
      this.#set({ phase: "paused", note: `Recording paused: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  /** Lesson capture and workflow runs share the input hook, and must not be recorded. */
  hold(reason: string): void {
    this.#holds.add(reason);
    this.#syncCapture();
  }

  release(reason: string): void {
    if (!this.#holds.delete(reason)) return;
    try {
      this.#syncCapture();
    } catch (err) {
      this.#set({ phase: "paused", note: `Recording paused: ${err instanceof Error ? err.message : String(err)}` });
    }
  }

  setPrivateApps(list: string[]): WatchStatus {
    this.#privateApps = [...new Set(list.map((s) => s.trim()).filter(Boolean))].slice(0, 200);
    this.#writePlain("settings.json", { privateApps: this.#privateApps });
    this.#onChange();
    return this.status();
  }

  /** Ends recording on its own, and deletes old raw data. Call every minute or so. */
  tick(): void {
    const s = this.#state;
    const now = this.#now();
    if (s.phase === "recording" || s.phase === "paused") {
      const active = Object.entries(s.days).filter(([, n]) => n >= ACTIVE_DAY_ACTIONS).map(([d]) => d);
      const past = active.filter((d) => d !== dayOf(now));
      if (past.length >= TARGET_DAYS || now - s.startedAt > MAX_CALENDAR_DAYS * DAY_MS) this.end();
    }
    if (this.#state.endedAt && !this.#state.rawDeleted && now - this.#state.endedAt > KEEP_RAW_MS && this.#state.phase !== "learning") {
      this.deleteRaw();
    }
    if (this.#dirty) this.#save();
  }

  end(): WatchStatus {
    if (this.#state.phase !== "recording" && this.#state.phase !== "paused") return this.status();
    // Stop first: it hands over the text that was still being typed.
    this.#stopCapture();
    this.#set({ phase: "ended", endedAt: this.#now() });
    return this.status();
  }

  async learn(model: FormModelConfig | null, fetchImpl?: typeof fetch): Promise<LearnedWorkflow[]> {
    this.end();
    if (this.#state.phase === "learning") throw new Error("Already learning.");
    if (!this.#vault || this.#state.rawDeleted || this.#state.phase === "idle") throw new Error("There is no recording to learn from.");
    const vault = this.#vault;
    const epoch = this.#epoch;
    this.#set({ phase: "learning", note: null });
    try {
      const found = mineWorkflows(vault.events());
      const { workflows, note } = await nameWorkflows(found, model, { fetchImpl });
      if (epoch !== this.#epoch) return [];
      vault.write("learned", workflows);
      this.#set({ phase: "learned", note });
      return workflows;
    } catch (err) {
      if (epoch === this.#epoch) this.#set({ phase: "ended", note: err instanceof Error ? err.message : String(err) });
      throw err;
    }
  }

  learned(): LearnedWorkflow[] {
    return this.#vault?.read<LearnedWorkflow[]>("learned") ?? [];
  }

  dismiss(id: string): LearnedWorkflow[] {
    const rest = this.learned().filter((w) => w.id !== id);
    this.#vault?.write("learned", rest);
    this.#onChange();
    return rest;
  }

  frame(name: string): Buffer | null {
    return this.#state.rawDeleted ? null : (this.#vault?.frame(name) ?? null);
  }

  /** Remove the recording, keep what was learned. */
  deleteRaw(): WatchStatus {
    if (this.#state.phase === "recording" || this.#state.phase === "paused" || this.#state.phase === "learning") {
      throw new Error("Stop the recording first.");
    }
    if (this.#state.phase !== "idle") {
      this.#vault?.dropRecording();
      this.#set({ rawDeleted: true, frameBytes: 0 });
    }
    return this.status();
  }

  deleteAll(): WatchStatus {
    this.#epoch += 1;
    this.#vault = null;
    this.#stopCapture();
    WatchVault.destroy(this.#dir);
    this.#state = { ...IDLE, days: {} };
    this.#dirty = false;
    this.#onChange();
    return this.status();
  }

  /** On quit: keep the phase, so recording continues at the next launch. */
  shutdown(): void {
    this.#stopCapture();
    if (this.#dirty) this.#save();
  }

  #syncCapture(): void {
    const want = this.#state.phase === "recording" && this.#holds.size === 0;
    if (want && !this.#capturing) {
      const blocked = this.#source.blocked();
      if (blocked) throw new Error(blocked);
      this.#source.start(
        (a) => this.#record(a),
        (ctx) => this.#isPrivate(ctx),
      );
      this.#capturing = true;
    } else if (!want) {
      this.#stopCapture();
    }
    this.#onChange();
  }

  #stopCapture(): void {
    if (!this.#capturing) return;
    this.#source.stop();
    this.#capturing = false;
  }

  #isPrivate(ctx: { app: string; window?: string | null; url?: string | null }): boolean {
    return isPrivateContext({ app: ctx.app, window: ctx.window, place: placeFromUrl(ctx.url) }, this.#privateApps);
  }

  #record(a: RawAction): void {
    const vault = this.#vault;
    if (!vault || this.#isPrivate(a)) return;
    const now = this.#now();
    const event: WatchEvent = { at: now, kind: a.kind, app: a.app.trim(), place: placeFromUrl(a.url) };
    if (a.role) event.role = a.role;
    const label = a.label?.replace(/\s+/g, " ").trim().slice(0, 120);
    if (label) event.label = classifySecretText(label) ? "(hidden)" : label;
    if (a.key) event.key = a.key;
    if (a.kind === "paste") event.value = { shape: "pasted", fp: null };
    if (a.kind === "type" || a.kind === "paste") {
      const text = a.text ?? "";
      if (a.secure || classifySecretField({ name: label }) || classifySecretText(text)) {
        event.secret = true;
        delete event.value;
      } else if (a.kind === "type") {
        if (!text.trim()) return;
        event.value = { shape: shapeOf(text), fp: vault.fingerprint(text) };
      }
    }

    const s = this.#state;
    const wantsFrame =
      !event.secret && a.kind !== "type" && !this.#shooting && now - this.#lastFrameAt >= FRAME_EVERY_MS && s.frameBytes < MAX_FRAME_BYTES;
    if (wantsFrame) {
      event.frame = String(s.frames + 1);
      s.frames += 1;
      this.#lastFrameAt = now;
      void this.#shoot(vault, event.frame);
    }
    try {
      vault.append(event);
    } catch (err) {
      this.#stopCapture();
      this.#set({ phase: "paused", note: `Recording paused: ${err instanceof Error ? err.message : String(err)}` });
      return;
    }
    s.actions += 1;
    const day = dayOf(now);
    s.days[day] = (s.days[day] ?? 0) + 1;
    this.#dirty = true;
    if (s.actions % 25 === 1) this.#save();
  }

  async #shoot(vault: WatchVault, name: string): Promise<void> {
    this.#shooting = true;
    try {
      const jpeg = await this.#source.picture();
      // Deleted, paused or switched to a private app while the picture was taken.
      if (!jpeg || vault !== this.#vault || !this.#capturing) return;
      this.#state.frameBytes += vault.saveFrame(name, jpeg);
      this.#dirty = true;
    } catch {
      // A missing picture never stops the recording.
    } finally {
      this.#shooting = false;
    }
  }

  #set(patch: Partial<State>): void {
    this.#state = { ...this.#state, ...patch };
    this.#save();
    this.#onChange();
  }

  #save(): void {
    if (!existsSync(this.#dir)) return;
    this.#writePlain(join("current", "state.json"), this.#state);
    this.#dirty = false;
  }

  #writePlain(name: string, value: unknown): void {
    const file = join(this.#root, name);
    writeFileSync(`${file}.tmp`, JSON.stringify(value), { mode: 0o600 });
    renameSync(`${file}.tmp`, file);
  }

  #load(): void {
    try {
      const raw = JSON.parse(readFileSync(join(this.#root, "settings.json"), "utf8")) as { privateApps?: unknown };
      if (Array.isArray(raw.privateApps)) this.#privateApps = raw.privateApps.filter((x): x is string => typeof x === "string");
    } catch {
      // defaults
    }
    if (!existsSync(join(this.#dir, "state.json"))) return;
    try {
      const saved = JSON.parse(readFileSync(join(this.#dir, "state.json"), "utf8")) as State;
      this.#vault = WatchVault.open(this.#dir, this.#box);
      this.#state = { ...IDLE, ...saved };
      // Amor closed in the middle of learning: the recording is still there.
      if (this.#state.phase === "learning") this.#state.phase = "ended";
    } catch (err) {
      // Keep the files: the Keychain may only be locked right now.
      console.warn("[watch] could not open the saved recording", err);
      this.#vault = null;
      this.#state = { ...IDLE, days: {}, note: "A saved recording couldn't be opened. Restart Amor to try again; starting a new one deletes it." };
    }
  }
}

function dayOf(at: number): string {
  const d = new Date(at);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
}
