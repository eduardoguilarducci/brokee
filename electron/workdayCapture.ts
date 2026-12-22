/**
 * macOS capture for workday recording: which control was clicked or filled
 * (Accessibility), and a picture of the active window (Screen Recording).
 */
import { desktopCapturer, screen } from "electron";
import { EventType, UiohookKey, uIOhook, type UiohookKeyboardEvent, type UiohookMouseEvent, type UiohookWheelEvent } from "uiohook-napi";
import { loadAxBridge, type AxBridge, type AxHandle } from "./desktopControl";
import { computerUseReady } from "./computerUseReady";
import { keyLabel, textChar } from "./desktopLessonCapture";
import { readComputerUsePrerequisites } from "./macPermissions";
import type { CaptureSource, RawAction } from "./workdayRecorder";

const TYPING_PAUSE_MS = 4_000;
const PICTURE_WIDTH = 1280;
const CHROMIUM = /chrome|chromium|edge|brave|arc|opera|vivaldi/i;
const BROWSER = /chrome|chromium|edge|brave|arc|opera|vivaldi|safari|firefox/i;
/** Text or decoration inside a control: the control around it is what was used. */
const INNER_ROLE = /^AX(StaticText|Image|Group|Unknown|Heading)$/;
const CONTROL_ROLE = /^AX(Button|Link|MenuItem|MenuBarItem|MenuButton|PopUpButton|CheckBox|RadioButton|Tab|Row|Cell|TextField|TextArea|ComboBox|SearchField|DisclosureTriangle|Switch)$/;
/** Keys worth keeping. Everything else is typing, or moving the cursor around. */
const KEPT_KEY = /^(Enter|Escape)$|^(?!Shift\+)(?:(?:Meta|Ctrl|Alt|Shift)\+)+(?:[A-Z0-9]|Enter|Delete|Backspace)$/;

type Control = Omit<RawAction, "kind" | "key" | "text">;
type Private = Parameters<CaptureSource["start"]>[1];

export class MacWorkdayCapture implements CaptureSource {
  #ax: AxBridge | null = null;
  #onAction: ((a: RawAction) => void) | null = null;
  #isPrivate: Private = () => true;
  #listener: ((e: UiohookKeyboardEvent | UiohookMouseEvent | UiohookWheelEvent) => void) | null = null;
  /** What is being typed right now, and where. Never leaves memory as text. */
  #typing: { control: Control; text: string } | null = null;
  #typingTimer: ReturnType<typeof setTimeout> | null = null;
  #exposed = new Set<number>();

  blocked(): string | null {
    if (process.platform !== "darwin") return "Recording work is only available on a Mac.";
    if (!computerUseReady(readComputerUsePrerequisites())) return "Grant Screen Recording and Accessibility to Amor.app first.";
    return null;
  }

  start(onAction: (a: RawAction) => void, isPrivate: Private): void {
    if (this.#listener) return;
    this.#ax ??= loadAxBridge();
    if (!this.#ax) throw new Error("Recording work needs macOS and its Accessibility permission.");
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
      throw err instanceof Error ? err : new Error("Could not start listening (Accessibility is required).");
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

  async picture(): Promise<Buffer | null> {
    const before = this.#activeWindow();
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
    const after = this.#activeWindow();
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
      const control = this.#controlAt(m.x, m.y);
      if (control) this.#onAction?.({ kind: m.button === 2 ? "right" : m.clicks === 2 ? "double" : "click", ...control });
      return;
    }
    if (e.type !== EventType.EVENT_KEY_PRESSED) return;
    const k = e as UiohookKeyboardEvent;
    if (k.keycode === UiohookKey.Backspace && !k.metaKey && !k.ctrlKey && !k.altKey) {
      if (this.#typing) this.#typing.text = this.#typing.text.slice(0, -1);
      return;
    }
    const chord = keyLabel(k);
    if (chord) {
      this.#flush();
      if (!KEPT_KEY.test(chord)) return;
      const control = this.#focusedControl();
      if (!control) return;
      if (chord === "Meta+V") this.#onAction?.({ kind: "paste", ...control });
      else this.#onAction?.({ kind: "key", app: control.app, window: control.window, url: control.url, key: chord });
      return;
    }
    const ch = textChar(k);
    if (!ch) return;
    if (!this.#typing) {
      const control = this.#focusedControl();
      if (!control) return;
      this.#typing = { control, text: "" };
    }
    // A password field only needs to be known as one.
    if (!this.#typing.control.secure) this.#typing.text += ch;
    if (this.#typingTimer) clearTimeout(this.#typingTimer);
    this.#typingTimer = setTimeout(() => this.#flush(), TYPING_PAUSE_MS);
  }

  #flush(): void {
    const t = this.#typing;
    this.#dropTyping();
    if (t && (t.text || t.control.secure)) this.#onAction?.({ kind: "type", ...t.control, text: t.text });
  }

  #dropTyping(): void {
    this.#typing = null;
    if (this.#typingTimer) clearTimeout(this.#typingTimer);
    this.#typingTimer = null;
  }

  #controlAt(x: number, y: number): Control | null {
    const ax = this.#ax!;
    const el = ax.elementAt(x, y);
    return el ? this.#describe(el) : null;
  }

  #focusedControl(): Control | null {
    const ax = this.#ax!;
    const system = ax.createSystemWide();
    const el = ax.copyAttribute(system, "AXFocusedUIElement");
    ax.release(system);
    return el ? this.#describe(el) : null;
  }

  #activeWindow(): { app: string; window: string | null; url: string | null; bounds: Electron.Rectangle } | null {
    const ax = this.#ax;
    if (!ax) return null;
    const own: AxHandle[] = [];
    const get = (el: AxHandle, name: string) => {
      const v = ax.copyAttribute(el, name);
      if (v) own.push(v);
      return v;
    };
    try {
      const system = ax.createSystemWide();
      own.push(system);
      const appEl = get(system, "AXFocusedApplication");
      const win = appEl && get(appEl, "AXFocusedWindow");
      if (!win) return null;
      const at = ax.pointFrom(get(win, "AXPosition"));
      const size = ax.sizeFrom(get(win, "AXSize"));
      const app = ax.stringFrom(get(appEl, "AXTitle"));
      if (!at || !size || !app || size.width < 1 || size.height < 1) return null;
      // Browsers publish the page address on the window; the site list needs it.
      const url = ax.urlFrom(get(win, "AXDocument")) ?? this.#focusedPageUrl(get);
      return { app, window: ax.stringFrom(get(win, "AXTitle")), url, bounds: { ...at, ...size } };
    } finally {
      own.forEach((v) => ax.release(v));
    }
  }

  #focusedPageUrl(get: (el: AxHandle, name: string) => AxHandle): string | null {
    const system = this.#ax!.createSystemWide();
    let el = get(system, "AXFocusedUIElement");
    this.#ax!.release(system);
    for (let up = 0; el && up < 40; up++) {
      const url = this.#ax!.urlFrom(get(el, "AXURL"));
      if (url && this.#ax!.stringFrom(get(el, "AXRole")) === "AXWebArea") return url;
      el = get(el, "AXParent");
    }
    return null;
  }

  /** Reads a control and everything around it, then lets go of all of it. */
  #describe(start: AxHandle): Control | null {
    const ax = this.#ax!;
    const own: AxHandle[] = [start];
    const get = (el: AxHandle, name: string) => {
      const v = ax.copyAttribute(el, name);
      if (v) own.push(v);
      return v;
    };
    const str = (el: AxHandle, name: string) => ax.stringFrom(get(el, name))?.trim() || null;
    try {
      const pid = ax.getPid(start);
      if (pid == null || pid === process.pid) return null;
      const appEl = ax.createApplication(pid);
      own.push(appEl);
      ax.setTimeoutSeconds(appEl, 0.25);
      const app = str(appEl, "AXTitle");
      if (!app) return null;
      if (!this.#exposed.has(pid)) {
        this.#exposed.add(pid);
        ax.exposeWebContent(appEl, CHROMIUM.test(app));
      }

      let control: AxHandle = start;
      let role = str(start, "AXRole");
      let inner: string | null = null;
      if (role && INNER_ROLE.test(role)) {
        inner = name(start, role);
        let up = get(start, "AXParent");
        for (let n = 0; up && n < 5; n++) {
          const r = str(up, "AXRole");
          if (r && CONTROL_ROLE.test(r)) {
            control = up;
            role = r;
            break;
          }
          up = get(up, "AXParent");
        }
      }
      const label = name(control, role) ?? inner;

      let url: string | null = null;
      let window: string | null = null;
      let el: AxHandle | null = control;
      for (let n = 0; el && n < 60; n++) {
        const r = str(el, "AXRole");
        // The outermost page: a form inside an embedded frame still belongs to its site.
        if (r === "AXWebArea") url = ax.urlFrom(get(el, "AXURL")) ?? url;
        if (r === "AXWindow") {
          window = str(el, "AXTitle");
          url ??= ax.urlFrom(get(el, "AXDocument"));
          break;
        }
        el = get(el, "AXParent");
      }
      const secure = str(control, "AXSubrole") === "AXSecureTextField";
      return { app, window, url, role, label, secure };
    } finally {
      own.forEach((v) => ax.release(v));
    }

    function name(el: AxHandle, role: string | null): string | null {
      const given = str(el, "AXTitle") ?? str(el, "AXDescription") ?? str(el, "AXPlaceholderValue");
      if (given) return given;
      const titled = get(el, "AXTitleUIElement");
      const beside = titled ? (str(titled, "AXValue") ?? str(titled, "AXTitle")) : null;
      if (beside) return beside;
      // Static text is its own name. A field's value is not: that is what was typed.
      if (role === "AXStaticText") return str(el, "AXValue");
      return str(el, "AXIdentifier") ?? str(el, "AXHelp");
    }
  }
}
