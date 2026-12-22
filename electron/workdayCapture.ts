/**
 * Capture for workday recording: which control was clicked or filled, and a
 * picture of the active window. The system-specific reading is behind
 * DesktopReader: Accessibility on a Mac, UI Automation on Windows.
 */
import { desktopCapturer, screen } from "electron";
import { EventType, UiohookKey, uIOhook, type UiohookKeyboardEvent, type UiohookMouseEvent, type UiohookWheelEvent } from "uiohook-napi";
import { computerUseReady } from "./computerUseReady";
import { keyLabel, textChar } from "./desktopLessonCapture";
import { MacReader } from "./macReader";
import { readDesktopPrerequisites } from "./macPermissions";
import { WinDesktop } from "./winDesktop";
import type { CaptureSource, RawAction } from "./workdayRecorder";

const TYPING_PAUSE_MS = 4_000;
const PICTURE_WIDTH = 1280;
/** Two presses further apart than this are two clicks, however quick. */
const DOUBLE_CLICK_PX = 8;
const BROWSER = /chrome|chromium|edge|brave|arc|opera|vivaldi|safari|firefox/i;
const WINDOWS = process.platform === "win32";
/** Keys worth keeping. Everything else is typing, or moving the cursor around. */
const KEPT_KEY = /^(Enter|Escape)$|^(?!Shift\+)(?:(?:Meta|Ctrl|Alt|Shift)\+)+(?:[A-Z0-9]|Enter|Delete|Backspace)$/;
const PASTE = WINDOWS ? "Ctrl+V" : "Meta+V";

export type Control = Omit<RawAction, "kind" | "key" | "text">;
export type ActiveWindow = { app: string; window: string | null; url: string | null; bounds: Electron.Rectangle };

export type DesktopReader = {
  controlAt: (x: number, y: number) => Control | null | Promise<Control | null>;
  focusedControl: () => Control | null | Promise<Control | null>;
  activeWindow: () => ActiveWindow | null | Promise<ActiveWindow | null>;
};

function createReader(): DesktopReader {
  if (!WINDOWS) return new MacReader();
  const win = WinDesktop.shared();
  void win.start().catch((err) => console.warn("[watch]", err));
  return {
    controlAt: (x, y) => win.controlAt(x, y),
    focusedControl: () => win.focusedControl(),
    activeWindow: async () => {
      const w = await win.activeWindow();
      // Electron measures screens in scaled units, Windows in pixels.
      return w && { ...w, bounds: screen.screenToDipRect(null, w.bounds) };
    },
  };
}

type Private = Parameters<CaptureSource["start"]>[1];

export class WorkdayCapture implements CaptureSource {
  #reader: DesktopReader | null = null;
  #onAction: ((a: RawAction) => void) | null = null;
  #isPrivate: Private = () => true;
  #listener: ((e: UiohookKeyboardEvent | UiohookMouseEvent | UiohookWheelEvent) => void) | null = null;
  /** What is being typed right now, and where. Never leaves memory as text. */
  #typing: { control: Promise<Control | null>; text: string } | null = null;
  #typingTimer: ReturnType<typeof setTimeout> | null = null;
  #lastPress = { x: 0, y: 0 };
  /** Reading a control can take a moment; actions are still handed over in order. */
  #order: Promise<void> = Promise.resolve();

  blocked(): string | null {
    if (process.platform !== "darwin" && !WINDOWS) return "Recording work is only available on Mac and Windows.";
    if (!computerUseReady(readDesktopPrerequisites())) return "Grant Screen Recording and Accessibility to Amor.app first.";
    return null;
  }

  start(onAction: (a: RawAction) => void, isPrivate: Private): void {
    if (this.#listener) return;
    this.#reader ??= createReader();
    this.#onAction = onAction;
    this.#isPrivate = isPrivate;
    this.#listener = (e) => {
      try {
        this.#handle(e);
      } catch (err) {
        console.warn("[watch] could not read an action", err);
      }
    };
    uIOhook.on("input", this.#listener);
    try {
      uIOhook.start();
    } catch (err) {
      this.#detach();
      throw err instanceof Error ? err : new Error("Could not start listening to clicks and keys.");
    }
  }

  stop(): void {
    if (!this.#listener) return;
    this.#flush();
    this.#detach();
    try {
      uIOhook.stop();
    } catch {
      // already stopped
    }
  }

  #detach(): void {
    if (this.#listener) uIOhook.off("input", this.#listener);
    this.#listener = null;
    this.#onAction = null;
    this.#dropTyping();
  }

  /** Asks now, while the screen still shows what was used, and reports in turn. */
  #report(control: Promise<Control | null>, action: (c: Control) => RawAction): void {
    const send = this.#onAction;
    this.#order = this.#order.then(async () => {
      try {
        const c = await control;
        if (c?.app) send?.(action(c));
      } catch (err) {
        console.warn("[watch] could not read an action", err);
      }
    });
  }

  async #ask(read: (r: DesktopReader) => Control | null | Promise<Control | null>): Promise<Control | null> {
    return this.#reader ? read(this.#reader) : null;
  }

  async picture(): Promise<Buffer | null> {
    const before = (await this.#reader?.activeWindow()) ?? null;
    if (!before || this.#isPrivate(before)) return null;
    // Can't tell which site this is, so it can't be checked against the private list.
    if (BROWSER.test(before.app) && !before.url) return null;
    const { bounds } = before;
    const display = screen.getDisplayMatching(bounds);
    const scale = Math.min(display.scaleFactor, PICTURE_WIDTH / bounds.width);
    const sources = await desktopCapturer.getSources({
      types: ["screen"],
      thumbnailSize: { width: Math.round(display.size.width * scale), height: Math.round(display.size.height * scale) },
      fetchWindowIcons: false,
    });
    const shot = sources.find((s) => s.display_id === String(display.id)) ?? (sources.length === 1 ? sources[0] : undefined);
    if (!shot || shot.thumbnail.isEmpty()) return null;
    // The person may have switched windows while the picture was taken.
    const after = await this.#reader!.activeWindow();
    if (!after || this.#isPrivate(after) || after.app !== before.app || after.window !== before.window || after.url !== before.url) return null;
    const size = shot.thumbnail.getSize();
    const k = size.width / display.size.width;
    const x = Math.max(0, Math.round((bounds.x - display.bounds.x) * k));
    const y = Math.max(0, Math.round((bounds.y - display.bounds.y) * k));
    const width = Math.min(size.width - x, Math.round(bounds.width * k));
    const height = Math.min(size.height - y, Math.round(bounds.height * k));
    if (width < 40 || height < 40) return null;
    return shot.thumbnail.crop({ x, y, width, height }).toJPEG(55);
  }

  #handle(e: UiohookKeyboardEvent | UiohookMouseEvent | UiohookWheelEvent): void {
    // On press, not release: by release the page may already have changed.
    if (e.type === EventType.EVENT_MOUSE_PRESSED) {
      this.#flush();
      const m = e as UiohookMouseEvent;
      // The library counts clicks by time alone, so two quick clicks on two buttons count as a double.
      const samePlace = Math.abs(m.x - this.#lastPress.x) <= DOUBLE_CLICK_PX && Math.abs(m.y - this.#lastPress.y) <= DOUBLE_CLICK_PX;
      this.#lastPress = { x: m.x, y: m.y };
      const kind = m.button === 2 ? "right" : m.clicks === 2 && samePlace ? "double" : "click";
      this.#report(this.#ask((r) => r.controlAt(m.x, m.y)), (c) => ({ kind, ...c }));
      return;
    }
    if (e.type !== EventType.EVENT_KEY_PRESSED) return;
    const k = e as UiohookKeyboardEvent;
    // AltGr arrives as Ctrl+Alt on Windows. It types a character, it isn't a shortcut.
    if (WINDOWS && k.ctrlKey && k.altKey) return;
    if (k.keycode === UiohookKey.Backspace && !k.metaKey && !k.ctrlKey && !k.altKey) {
      if (this.#typing) this.#typing.text = this.#typing.text.slice(0, -1);
      return;
    }
    const chord = keyLabel(k);
    if (chord) {
      this.#flush();
      if (!KEPT_KEY.test(chord)) return;
      this.#report(
        this.#ask((r) => r.focusedControl()),
        (c) => (chord === PASTE ? { kind: "paste", ...c } : { kind: "key", app: c.app, window: c.window, url: c.url, key: chord }),
      );
      return;
    }
    const ch = textChar(k);
    if (!ch) return;
    if (!this.#typing) {
      const control = this.#ask((r) => r.focusedControl());
      control.catch(() => undefined);
      this.#typing = { control, text: "" };
    }
    this.#typing.text += ch;
    if (this.#typingTimer) clearTimeout(this.#typingTimer);
    this.#typingTimer = setTimeout(() => this.#flush(), TYPING_PAUSE_MS);
  }

  #flush(): void {
    const t = this.#typing;
    this.#dropTyping();
    if (t) this.#report(t.control, (c) => ({ kind: "type", ...c, text: c.secure ? "" : t.text }));
  }

  #dropTyping(): void {
    this.#typing = null;
    if (this.#typingTimer) clearTimeout(this.#typingTimer);
    this.#typingTimer = null;
  }
}
