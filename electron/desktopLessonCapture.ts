/**
 * Full-desktop frame capture + global input hooks for Amor Lessons.
 */

import { desktopCapturer, screen } from "electron";
import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { execFile } from "node:child_process";
import { WinDesktop } from "./winDesktop";
import { promisify } from "node:util";
import {
  EventType,
  UiohookKey,
  uIOhook,
  type UiohookKeyboardEvent,
  type UiohookMouseEvent,
  type UiohookWheelEvent,
} from "uiohook-napi";

const execFileAsync = promisify(execFile);

export type DesktopCaptureEvent = {
  type: string;
  payload: Record<string, unknown>;
};

export type DesktopFrameResult = {
  width: number;
  height: number;
};

type Listener = (event: DesktopCaptureEvent) => void;

const KEYCODE_CHAR: Record<number, string> = (() => {
  const map: Record<number, string> = {
    [UiohookKey.Space]: " ",
    [UiohookKey.Minus]: "-",
    [UiohookKey.Equal]: "=",
    [UiohookKey.Comma]: ",",
    [UiohookKey.Period]: ".",
    [UiohookKey.Slash]: "/",
    [UiohookKey.Semicolon]: ";",
    [UiohookKey.Quote]: "'",
    [UiohookKey.BracketLeft]: "[",
    [UiohookKey.BracketRight]: "]",
    [UiohookKey.Backslash]: "\\",
    [UiohookKey.Backquote]: "`",
  };
  const letters = "ABCDEFGHIJKLMNOPQRSTUVWXYZ";
  for (const ch of letters) {
    const code = (UiohookKey as Record<string, number>)[ch];
    if (typeof code === "number") map[code] = ch.toLowerCase();
  }
  for (let d = 0; d <= 9; d++) {
    const code = (UiohookKey as Record<string, number>)[String(d)];
    if (typeof code === "number") map[code] = String(d);
  }
  return map;
})();

function viewportSize(): { width: number; height: number } {
  const display = screen.getPrimaryDisplay();
  return {
    width: Math.round(display.size.width * display.scaleFactor),
    height: Math.round(display.size.height * display.scaleFactor),
  };
}

function mouseButtonName(button: unknown): "left" | "right" | "middle" {
  // uiohook button: 1 left, 2 right, 3 middle (varies by platform)
  const n = typeof button === "number" ? button : Number(button);
  if (n === 2) return "right";
  if (n === 3) return "middle";
  return "left";
}

export function keyLabel(e: UiohookKeyboardEvent): string | null {
  const parts: string[] = [];
  if (e.metaKey) parts.push("Meta");
  if (e.ctrlKey) parts.push("Ctrl");
  if (e.altKey) parts.push("Alt");
  if (e.shiftKey) parts.push("Shift");

  const special: Record<number, string> = {
    [UiohookKey.Enter]: "Enter",
    [UiohookKey.Tab]: "Tab",
    [UiohookKey.Escape]: "Escape",
    [UiohookKey.Backspace]: "Backspace",
    [UiohookKey.Delete]: "Delete",
    [UiohookKey.ArrowLeft]: "ArrowLeft",
    [UiohookKey.ArrowRight]: "ArrowRight",
    [UiohookKey.ArrowUp]: "ArrowUp",
    [UiohookKey.ArrowDown]: "ArrowDown",
  };
  if (special[e.keycode]) {
    parts.push(special[e.keycode]!);
    return parts.join("+");
  }
  if (e.metaKey || e.ctrlKey || e.altKey) {
    const ch = KEYCODE_CHAR[e.keycode];
    if (ch) {
      parts.push(ch.toUpperCase());
      return parts.join("+");
    }
  }
  return null;
}

export function textChar(e: UiohookKeyboardEvent): string | null {
  if (e.metaKey || e.ctrlKey || e.altKey) return null;
  const ch = KEYCODE_CHAR[e.keycode];
  if (!ch) return null;
  if (ch.length === 1 && /[a-z]/.test(ch)) {
    return e.shiftKey ? ch.toUpperCase() : ch;
  }
  return ch;
}

async function frontApp(): Promise<string | null> {
  if (process.platform === "win32") return (await WinDesktop.shared().activeWindow())?.app ?? null;
  if (process.platform !== "darwin") return null;
  const { stdout } = await execFileAsync("osascript", [
    "-e",
    'tell application "System Events" to get name of first application process whose frontmost is true',
  ]);
  return stdout.trim();
}

export class DesktopLessonCapture {
  #listeners = new Set<Listener>();
  #running = false;
  #textBuf = "";
  #lastApp: string | null = null;
  #appTimer: ReturnType<typeof setInterval> | null = null;
  #onInput: ((e: UiohookKeyboardEvent | UiohookMouseEvent | UiohookWheelEvent) => void) | null =
    null;

  onEvent(listener: Listener): () => void {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  }

  start(): void {
    if (this.#running) return;
    this.#running = true;
    this.#textBuf = "";
    this.#lastApp = null;

    this.#onInput = (e) => this.#handleInput(e);
    uIOhook.on("input", this.#onInput);
    try {
      uIOhook.start();
    } catch (err) {
      this.#running = false;
      uIOhook.off("input", this.#onInput);
      this.#onInput = null;
      throw err instanceof Error
        ? err
        : new Error("Failed to start desktop input capture (Accessibility required).");
    }

    this.#appTimer = setInterval(() => {
      void this.#pollFrontApp();
    }, 800);
    void this.#pollFrontApp();
  }

  stop(): void {
    if (!this.#running) return;
    this.#running = false;
    this.#flushText();
    if (this.#appTimer) {
      clearInterval(this.#appTimer);
      this.#appTimer = null;
    }
    if (this.#onInput) {
      uIOhook.off("input", this.#onInput);
      this.#onInput = null;
    }
    try {
      uIOhook.stop();
    } catch {
      // Best-effort stop.
    }
  }

  async captureFrameToFile(destPath: string): Promise<DesktopFrameResult | null> {
    const display = screen.getPrimaryDisplay();
    const width = Math.max(1, Math.round(display.size.width * display.scaleFactor));
    const height = Math.max(1, Math.round(display.size.height * display.scaleFactor));
    try {
      const sources = await desktopCapturer.getSources({
        types: ["screen"],
        thumbnailSize: { width, height },
      });
      const primaryId = String(display.id);
      const source =
        sources.find((s) => s.display_id === primaryId) ||
        sources.find((s) => /screen|entire/i.test(s.name)) ||
        sources[0];
      if (!source) return null;
      const png = source.thumbnail.toPNG();
      if (!png.length) return null;
      writeFileSync(destPath, png);
      const size = source.thumbnail.getSize();
      return { width: size.width || width, height: size.height || height };
    } catch {
      return null;
    }
  }

  #emit(type: string, payload: Record<string, unknown>): void {
    const event: DesktopCaptureEvent = { type, payload };
    for (const listener of this.#listeners) {
      try {
        listener(event);
      } catch {
        // Ignore listener errors.
      }
    }
  }

  #flushText(): void {
    if (!this.#textBuf) return;
    const vp = viewportSize();
    this.#emit("text.input", { text: this.#textBuf, viewport: vp, x: 0, y: 0 });
    this.#textBuf = "";
  }

  #handleInput(e: UiohookKeyboardEvent | UiohookMouseEvent | UiohookWheelEvent): void {
    if (!this.#running) return;
    const vp = viewportSize();

    if (e.type === EventType.EVENT_KEY_PRESSED) {
      const ke = e as UiohookKeyboardEvent;
      const chord = keyLabel(ke);
      if (chord) {
        this.#flushText();
        this.#emit("key.press", { key: chord, viewport: vp });
        return;
      }
      const ch = textChar(ke);
      if (ch) {
        this.#textBuf += ch;
        return;
      }
      return;
    }

    if (e.type === EventType.EVENT_MOUSE_CLICKED) {
      this.#flushText();
      const me = e as UiohookMouseEvent;
      const button = mouseButtonName(me.button);
      const type =
        me.clicks >= 2
          ? "pointer.double"
          : button === "right"
            ? "pointer.right"
            : "pointer.click";
      this.#emit(type, {
        x: me.x,
        y: me.y,
        viewport: vp,
        button,
        clicks: me.clicks,
      });
      return;
    }

    if (e.type === EventType.EVENT_MOUSE_WHEEL) {
      this.#flushText();
      const we = e as UiohookWheelEvent;
      this.#emit("pointer.scroll", {
        x: we.x,
        y: we.y,
        dx: we.direction === 4 ? we.rotation * we.amount : 0,
        dy: we.direction === 3 ? we.rotation * we.amount : 0,
        viewport: vp,
      });
    }
  }

  async #pollFrontApp(): Promise<void> {
    if (!this.#running) return;
    try {
      const name = await frontApp();
      if (!this.#running || !name || name === this.#lastApp) return;
      this.#lastApp = name;
      this.#flushText();
      this.#emit("app.focus", { app: name });
    } catch {
      // Accessibility may block System Events until granted.
    }
  }
}

/** Path helper kept near capture for tests. */
export function frameDest(spoolDir: string, fileName: string): string {
  return join(spoolDir, "frames", fileName);
}
