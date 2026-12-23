/** Reads the control in use and the active window on a Mac, through Accessibility. */
import { loadAxBridge, type AxBridge, type AxHandle } from "./desktopControl";
import type { ActiveWindow, Control, DesktopReader } from "./workdayCapture";

const CHROMIUM = /chrome|chromium|edge|brave|arc|opera|vivaldi/i;
/** Text or decoration inside a control: the control around it is what was used. */
const INNER_ROLE = /^AX(StaticText|Image|Group|Unknown|Heading)$/;
const CONTROL_ROLE = /^AX(Button|Link|MenuItem|MenuBarItem|MenuButton|PopUpButton|CheckBox|RadioButton|Tab|Row|Cell|TextField|TextArea|ComboBox|SearchField|DisclosureTriangle|Switch)$/;

export class MacReader implements DesktopReader {
  readonly #ax: AxBridge;
  #exposed = new Set<number>();

  constructor() {
    const ax = loadAxBridge();
    if (!ax) throw new Error("Recording work needs macOS and its Accessibility permission.");
    this.#ax = ax;
  }

  controlAt(x: number, y: number): Control | null {
    const ax = this.#ax;
    const el = ax.elementAt(x, y);
    return el ? this.#describe(el) : null;
  }

  focusedControl(): Control | null {
    const ax = this.#ax;
    const system = ax.createSystemWide();
    const el = ax.copyAttribute(system, "AXFocusedUIElement");
    ax.release(system);
    return el ? this.#describe(el) : null;
  }

  activeWindow(): ActiveWindow | null {
    const ax = this.#ax;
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
    const system = this.#ax.createSystemWide();
    let el = get(system, "AXFocusedUIElement");
    this.#ax.release(system);
    for (let up = 0; el && up < 40; up++) {
      const url = this.#ax.urlFrom(get(el, "AXURL"));
      if (url && this.#ax.stringFrom(get(el, "AXRole")) === "AXWebArea") return url;
      el = get(el, "AXParent");
    }
    return null;
  }

  /** Reads a control and everything around it, then lets go of all of it. */
  #describe(start: AxHandle): Control | null {
    const ax = this.#ax;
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
