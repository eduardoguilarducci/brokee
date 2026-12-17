/**
 * Amor's CRM view: a dedicated, always-warm browser view for the broker's web CRM.
 *
 * Why a dedicated view (D-07): the CRM is loaded once at launch in its own
 * persistent profile (the broker signs in once, inside Amor), stays in memory,
 * and is never throttled while hidden. A lookup then costs only the CRM's own
 * search and record load, driven in-process through the page structure: no
 * screenshots, no synthetic mouse on the screen, no model, no macOS permissions.
 * This borrows Freefall's and Opensky's speed ideas (warm session, act as soon as
 * the answer is on the page, per-action timing, recorded workflows) without their
 * screen streaming.
 *
 * Read only: Amor types into the CRM's search box and opens a record. It never
 * presses Save, Submit or Delete.
 */
import { BrowserWindow, WebContentsView, type WebContents } from "electron";
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { crmPageScript, type PageCommand } from "../src/crm/pageAgent";
import {
  findCallerInCrm,
  type CrmRecipe,
  type LookupResult,
  type LookupStep,
  type PageDriver,
} from "../src/crm/lookupRunner";
import type { CallerIdentity } from "../src/crm/callerMatch";
import {
  DEFAULT_CRM_URL,
  normalizeCrmUrl,
  type CrmConnection,
  type CrmSettingsView,
} from "../src/crm/crmSettings";

type Stored = { url: string; recipes: Record<string, CrmRecipe> };

const PARTITION = "persist:amor-crm";
/** Size the hidden view lays pages out at (a common laptop viewport). */
const HIDDEN_BOUNDS = { x: 0, y: 0, width: 1280, height: 860 };

export type CrmLookupInput = CallerIdentity & { lookupId: string; openRecord?: boolean };

export class CrmNavigator {
  private view: WebContentsView | null = null;
  private stored: Stored;
  private revealed = false;
  private bounds: { x: number; y: number; width: number; height: number } | null = null;
  private activeLookup = 0;
  private connection: CrmConnection = "not_set_up";

  constructor(
    private readonly window: BrowserWindow,
    private readonly settingsPath: string,
    private readonly emit: (channel: string, payload: unknown) => void,
  ) {
    this.stored = this.load();
  }

  // ——— settings ———

  private load(): Stored {
    const envUrl = normalizeCrmUrl(process.env.AMOR_CRM_URL || "");
    try {
      if (existsSync(this.settingsPath)) {
        const raw = JSON.parse(readFileSync(this.settingsPath, "utf8")) as Partial<Stored>;
        return {
          url: envUrl || normalizeCrmUrl(raw.url || "") || DEFAULT_CRM_URL,
          recipes: raw.recipes && typeof raw.recipes === "object" ? raw.recipes : {},
        };
      }
    } catch (err) {
      console.warn("[crm] could not read settings", err);
    }
    return { url: envUrl || DEFAULT_CRM_URL, recipes: {} };
  }

  private save(): void {
    try {
      writeFileSync(this.settingsPath, JSON.stringify(this.stored, null, 2));
    } catch (err) {
      console.warn("[crm] could not save settings", err);
    }
  }

  getSettings(): CrmSettingsView {
    let origin = "";
    try {
      origin = new URL(this.stored.url).origin;
    } catch {
      // empty
    }
    return {
      url: this.stored.url,
      defaultUrl: DEFAULT_CRM_URL,
      connection: this.connection,
      recorded: Boolean(origin && this.stored.recipes[origin]),
      currentUrl: this.view?.webContents.getURL() || null,
    };
  }

  setUrl(raw: string): CrmSettingsView {
    const url = normalizeCrmUrl(raw);
    if (!url) throw new Error("Enter your CRM's web address, like https://crm.example.com");
    this.stored.url = url;
    this.save();
    this.connection = "checking";
    void this.warm(true);
    return this.getSettings();
  }

  forgetRecipe(): CrmSettingsView {
    try {
      delete this.stored.recipes[new URL(this.stored.url).origin];
      this.save();
    } catch {
      // ignore
    }
    return this.getSettings();
  }

  // ——— the view ———

  private ensureView(): WebContentsView {
    if (this.view && !this.view.webContents.isDestroyed()) return this.view;
    const view = new WebContentsView({
      webPreferences: {
        partition: PARTITION,
        contextIsolation: true,
        nodeIntegration: false,
        sandbox: true,
        spellcheck: false,
        // Keep timers and rendering at full speed while the view is hidden: the
        // lookup runs before the broker ever looks at the CRM.
        backgroundThrottling: false,
      },
    });
    const wc = view.webContents;
    // The CRM gets no camera, mic, location or notifications from Amor.
    wc.session.setPermissionRequestHandler((_wc, _permission, cb) => cb(false));
    // Popups (e.g. "open in new tab", SSO) stay in the same view.
    wc.setWindowOpenHandler(({ url }) => {
      if (/^https?:/i.test(url)) void wc.loadURL(url).catch(() => undefined);
      return { action: "deny" };
    });
    wc.on("did-finish-load", () => void this.refreshConnection());
    wc.on("did-navigate-in-page", () => void this.refreshConnection());
    this.window.contentView.addChildView(view);
    view.setBounds(HIDDEN_BOUNDS);
    view.setVisible(false);
    this.view = view;
    return view;
  }

  /** Load the CRM in the background so the first lookup doesn't pay for it. */
  async warm(force = false): Promise<void> {
    const view = this.ensureView();
    const current = view.webContents.getURL();
    if (!force && current && sameOrigin(current, this.stored.url)) return;
    this.connection = "checking";
    this.emitStatus();
    await view.webContents.loadURL(this.stored.url).catch((err) => {
      if (!String(err).includes("ERR_ABORTED")) console.warn("[crm] warm failed", err);
    });
  }

  private async refreshConnection(): Promise<void> {
    if (!this.view) return;
    try {
      const probe = (await this.driver().run({ op: "probe" })) as { signedOut?: boolean; ready?: boolean };
      this.connection = probe.signedOut ? "signed_out" : "connected";
    } catch {
      this.connection = "unreachable";
    }
    this.emitStatus();
  }

  private emitStatus(): void {
    this.emit("crm:status", this.getSettings());
  }

  /** Put the CRM view over the browser slot (true) or hide it (false). */
  reveal(on: boolean): void {
    this.revealed = on;
    this.applyBounds();
    if (on) void this.warm();
  }

  /** Last bounds of the browser slot in the window, or null when it is hidden. */
  slotBounds(): { x: number; y: number; width: number; height: number } | null {
    return this.bounds;
  }

  isRevealed(): boolean {
    return this.revealed;
  }

  /** Called with the browser slot's bounds (null when the slot is hidden). */
  setSlotBounds(bounds: { x: number; y: number; width: number; height: number } | null): void {
    this.bounds = bounds;
    this.applyBounds();
  }

  private applyBounds(): void {
    if (!this.view) return;
    if (this.revealed && this.bounds) {
      // Re-add so the CRM sits above the other browser view.
      this.window.contentView.addChildView(this.view);
      this.view.setBounds(this.bounds);
      this.view.setVisible(true);
    } else {
      this.view.setVisible(false);
      this.view.setBounds(HIDDEN_BOUNDS);
    }
  }

  // ——— lookups ———

  private driver(): PageDriver {
    const wc = this.ensureView().webContents;
    return {
      run: (cmd: PageCommand) => runInPage(wc, cmd),
      load: async (url: string) => {
        await wc.loadURL(url).catch((err) => {
          if (!String(err).includes("ERR_ABORTED")) throw err;
        });
      },
      waitForLoad: (ms = 3000) => waitForLoad(wc, ms),
      currentUrl: () => wc.getURL(),
    };
  }

  async lookup(input: CrmLookupInput): Promise<LookupResult & { lookupId: string; crmUrl: string }> {
    const token = ++this.activeLookup;
    this.ensureView();
    const base = this.stored.url;
    let origin = "";
    try {
      origin = new URL(base).origin;
    } catch {
      // ignore
    }
    const started = Date.now();
    const result = await findCallerInCrm(this.driver(), {
      baseUrl: base,
      who: { phone: input.phone, firstName: input.firstName, lastName: input.lastName },
      recipe: this.stored.recipes[origin] ?? null,
      openRecord: input.openRecord !== false,
      deadlineMs: 15_000,
      isCancelled: () => token !== this.activeLookup,
      onStep: (steps: LookupStep[]) => {
        if (token !== this.activeLookup) return;
        this.emit("crm:progress", { lookupId: input.lookupId, steps, elapsedMs: Date.now() - started });
      },
    });
    if (result.status === "found" && result.recipe) {
      this.stored.recipes[result.recipe.origin] = result.recipe;
      this.save();
    }
    if (result.status === "signed_out") this.connection = "signed_out";
    else if (result.status !== "error") this.connection = "connected";
    this.emitStatus();
    // Per-action timing log (feeds the pilot log and the E8 speed comparison).
    console.log(
      `[crm] lookup ${input.lookupId} → ${result.status} in ${result.totalMs} ms`,
      result.steps.map((s) => `${s.id}:${s.state}${s.ms != null ? `:${s.ms}ms` : ""}`).join(" "),
      result.query ? `query="${result.query}"` : "",
    );
    return { ...result, lookupId: input.lookupId, crmUrl: base };
  }

  cancel(): void {
    this.activeLookup++;
  }

  destroy(): void {
    this.cancel();
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
    this.view = null;
  }
}

function sameOrigin(a: string, b: string): boolean {
  try {
    return new URL(a).origin === new URL(b).origin;
  } catch {
    return false;
  }
}

function waitForLoad(wc: WebContents, ms: number): Promise<void> {
  if (!wc.isLoading()) return Promise.resolve();
  return new Promise((resolve) => {
    const timer = setTimeout(done, ms);
    function done() {
      clearTimeout(timer);
      wc.removeListener("did-stop-loading", done);
      resolve();
    }
    wc.once("did-stop-loading", done);
  });
}

/**
 * Run a page-agent command. If the main frame navigates while it runs (a click
 * or Enter that loads a new page), the old page's promise never settles: wait
 * for the new page instead and run the command again there, once.
 */
async function runInPage(wc: WebContents, cmd: PageCommand, retried = false): Promise<unknown> {
  const script = crmPageScript(cmd);
  let onNav: ((...args: unknown[]) => void) | null = null;
  const navigated = new Promise<"navigated">((resolve) => {
    onNav = (...args: unknown[]) => {
      // did-start-navigation(event, url, isInPlace, isMainFrame)
      const isInPlace = Boolean(args[2]);
      const isMainFrame = args[3] !== false;
      if (isMainFrame && !isInPlace) resolve("navigated");
    };
    wc.on("did-start-navigation", onNav as never);
  });
  const timeout = new Promise<"timeout">((resolve) => setTimeout(() => resolve("timeout"), 8000));
  try {
    const out = await Promise.race([wc.executeJavaScript(script, true), navigated, timeout]);
    if (out === "navigated" || out === "timeout") {
      if (retried) throw new Error(`CRM page did not answer (${out})`);
      await waitForLoad(wc, 6000);
      return runInPage(wc, cmd, true);
    }
    return out;
  } catch (err) {
    if (!retried && /context|destroyed|navigat/i.test(String(err))) {
      await waitForLoad(wc, 6000);
      return runInPage(wc, cmd, true);
    }
    throw err;
  } finally {
    if (onNav) wc.removeListener("did-start-navigation", onNav as never);
  }
}
