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
 * Lookups are read only: Amor types into the CRM's search box and opens a record.
 * The one write is a new client (I-21): Amor opens and reads the CRM's New
 * contact form when the caller isn't in the CRM, and fills and submits it only
 * when the broker presses Save in Amor. It never deletes anything.
 */
import { interpretForm, type FormModelConfig } from "../src/crm/formInterpreter";
import { interpretHeardName } from "../src/crm/nameInterpreter";
import type { CrmFormField } from "../src/crm/newContact";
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
import type { CallerIdentity, TranscriptTurn } from "../src/crm/callerMatch";
import {
  createContactInCrm,
  openNewContactForm,
  type CreateContactResult,
  type NewContactFormResult,
} from "../src/crm/contactCreator";
import { updateRecordInCrm, type UpdateRecordRequest, type UpdateRecordResult } from "../src/crm/recordUpdater";
import type { FillValue } from "../src/crm/newContact";
import { findCustomerHandler } from "../src/crm/recipeWorkflow";
import type { ObjectiveHandler } from "../src/navigation/engine";
import type { NavDriver } from "../src/navigation/observation";
import { navPageScript } from "../src/navigation/pageRuntime";
import type { NavigationService } from "./navigationService";
import {
  DEFAULT_CRM_URL,
  normalizeCrmUrl,
  type CrmConnection,
  type CrmSettingsView,
} from "../src/crm/crmSettings";

type Stored = { url: string; recipes: Record<string, CrmRecipe> };

/**
 * Browser profile for the CRM. One per organization + user: authenticated
 * profiles are never shared across unrelated users or organizations. The
 * default (local) scope keeps the original profile so existing sign-ins survive.
 */
export function crmPartitionFor(scope: { orgId: string; userId: string } | null): string {
  if (!scope || scope.orgId === "local") return "persist:amor-crm";
  let h = 5381;
  const k = `${scope.orgId}\u0000${scope.userId}`;
  for (let i = 0; i < k.length; i++) h = ((h << 5) + h + k.charCodeAt(i)) | 0;
  return `persist:amor-crm-${(h >>> 0).toString(36)}`;
}
/** Size the hidden view lays pages out at (a common laptop viewport). */
const HIDDEN_BOUNDS = { x: 0, y: 0, width: 1280, height: 860 };
/** Narrowest width CRMs still lay out as desktop; smaller slots zoom out instead. */
const DESKTOP_LAYOUT_WIDTH = 1100;

export type CrmLookupInput = CallerIdentity & { lookupId: string; openRecord?: boolean; skipPhone?: boolean };

export class CrmNavigator {
  private view: WebContentsView | null = null;
  private stored: Stored;
  private revealed = false;
  private bounds: { x: number; y: number; width: number; height: number } | null = null;
  private activeLookup = 0;
  private connection: CrmConnection = "not_set_up";
  private nav: NavigationService | null = null;
  private model: (() => FormModelConfig | null) | null = null;
  private readonly formReadings = new Map<string, CrmFormField[]>();
  /** Lookups in flight through the engine, by navigation request id. */
  private readonly viaEngine = new Map<string, { input: CrmLookupInput; token: number; started: number; result?: LookupResult }>();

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
        partition: crmPartitionFor(this.nav?.scope ?? null),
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
      // A small slot (the live view in the call screen) shows the CRM scaled down,
      // still laid out at desktop width: a narrow viewport could switch the CRM to
      // its mobile layout and hide the search box mid-lookup.
      this.setZoom(Math.min(1, Math.max(0.3, this.bounds.width / DESKTOP_LAYOUT_WIDTH)));
      this.view.setVisible(true);
    } else {
      this.view.setVisible(false);
      this.view.setBounds(HIDDEN_BOUNDS);
      this.setZoom(1);
    }
  }

  private setZoom(factor: number): void {
    const wc = this.view?.webContents;
    if (!wc || wc.isDestroyed()) return;
    if (Math.abs(wc.getZoomFactor() - factor) > 0.01) wc.setZoomFactor(factor);
  }

  // ——— lookups ———

  private driver(): PageDriver {
    const wc = this.ensureView().webContents;
    return {
      run: (cmd: PageCommand) => runInPage(wc, crmPageScript(cmd)),
      load: async (url: string) => {
        await wc.loadURL(url).catch((err) => {
          if (!String(err).includes("ERR_ABORTED")) throw err;
        });
      },
      waitForLoad: (ms = 3000) => waitForLoad(wc, ms),
      currentUrl: () => wc.getURL(),
    };
  }

  /** The same view, driven by the navigation engine's page runtime. */
  navDriver(): NavDriver {
    const d = this.driver();
    const wc = this.ensureView().webContents;
    return { exec: (cmd) => runInPage(wc, navPageScript(cmd)), load: d.load, waitForLoad: d.waitForLoad, currentUrl: d.currentUrl };
  }

  /** Route lookups through the navigation engine (AMOR_NAV_ENGINE). Call before the view is created. */
  /** The model the broker configured (Lessons), read on each use. */
  useModel(get: () => FormModelConfig | null): void {
    this.model = get;
  }

  /**
   * Who the rules could not name. The model may only quote words that are in the
   * transcript; a made-up name comes back empty. Does not touch the CRM.
   */
  async hearName(turns: TranscriptTurn[]): Promise<{ firstName?: string; lastName?: string } | null> {
    const read = await interpretHeardName(turns, { model: this.model?.() ?? null, timeoutMs: 4000 });
    const who = [read.name?.firstName, read.name?.lastName].filter(Boolean).join(" ");
    console.log(`[crm] hear name by ${read.by} in ${read.ms} ms${read.note ? ` (${read.note})` : ""}${who ? ` → ${who}` : ""}`);
    return read.name;
  }

  useEngine(nav: NavigationService): void {
    this.nav = nav;
  }

  /**
   * find_customer for the engine: the existing lookup runner, with its recipe
   * kept as a versioned workflow in the registry (the first learned workflow).
   */
  findCustomerHandler(): ObjectiveHandler {
    return findCustomerHandler({
      pageDriver: () => this.driver(),
      baseUrl: () => this.stored.url,
      fallbackRecipe: (origin) => this.stored.recipes[origin] ?? null,
      context: (requestId) => {
        const ctx = this.viaEngine.get(requestId);
        if (!ctx) return null;
        return {
          who: { phone: ctx.input.phone, firstName: ctx.input.firstName, lastName: ctx.input.lastName, email: ctx.input.email },
          openRecord: ctx.input.openRecord !== false,
          skipPhone: ctx.input.skipPhone === true,
          isCancelled: () => ctx.token !== this.activeLookup,
          watch: () => this.revealed && this.bounds !== null,
          onStep: (steps: LookupStep[]) => {
            if (ctx.token !== this.activeLookup) return;
            this.emit("crm:progress", { lookupId: ctx.input.lookupId, steps, elapsedMs: Date.now() - ctx.started });
          },
          onResult: (r) => {
            ctx.result = r;
          },
        };
      },
    });
  }

  private async lookupViaEngine(input: CrmLookupInput, token: number): Promise<LookupResult> {
    const nav = this.nav!;
    const id = `crm_${input.lookupId}`;
    const ctx = { input, token, started: Date.now() } as { input: CrmLookupInput; token: number; started: number; result?: LookupResult };
    this.viaEngine.set(id, ctx);
    try {
      const name = [input.firstName, input.lastName].filter(Boolean).join(" ");
      const h = nav.start(
        {
          id,
          source: "call",
          objective: "find_customer",
          inputs: { ...(input.phone ? { phone: input.phone } : {}), ...(name ? { full_name: name } : {}), ...(input.lastName ? { last_name: input.lastName } : {}), ...(input.email ? { email: input.email } : {}) },
          target: { url: this.stored.url, appId: safeOrigin(this.stored.url) },
          deadlineMs: 15_000,
        },
        this.navDriver(),
      );
      const outcome = await h.outcome;
      if (ctx.result) {
        if (ctx.result.status === "found" && ctx.result.recipe) {
          this.stored.recipes[ctx.result.recipe.origin] = ctx.result.recipe;
          this.save();
        }
        return { ...ctx.result, engine: { strategy: outcome.strategy, reused: outcome.workflowReused, llmCalls: outcome.metrics.llmCalls } };
      }
      const common = { steps: [], totalMs: outcome.metrics.totalMs, recipe: null, query: null };
      // The engine routed to the broker (sign-in page): Amor never types credentials.
      if (outcome.path.includes("human") || outcome.path.length === 0) {
        const view = this.view?.webContents.getURL() ?? this.stored.url;
        if (/sign|log ?in|password|credential/i.test(outcome.message) || outcome.path.includes("human")) return { status: "signed_out", url: view, ...common };
      }
      return { status: "error", message: outcome.message, ...common };
    } finally {
      this.viaEngine.delete(id);
    }
  }

  async lookup(input: CrmLookupInput): Promise<LookupResult & { lookupId: string; crmUrl: string }> {
    const token = ++this.activeLookup;
    if (this.nav) {
      this.ensureView();
      const result = await this.lookupViaEngine(input, token);
      if (result.status === "signed_out") this.connection = "signed_out";
      else if (result.status !== "error") this.connection = "connected";
      this.emitStatus();
      return { ...result, lookupId: input.lookupId, crmUrl: this.stored.url };
    }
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
      who: { phone: input.phone, firstName: input.firstName, lastName: input.lastName, email: input.email },
      recipe: this.stored.recipes[origin] ?? null,
      openRecord: input.openRecord !== false,
      skipPhone: input.skipPhone === true,
      deadlineMs: 15_000,
      isCancelled: () => token !== this.activeLookup,
      watch: () => this.revealed && this.bounds !== null,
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

  // ——— new client (I-21) ———

  /** Open the CRM's New contact form and read its fields. Types nothing. */
  async readNewContactForm(): Promise<NewContactFormResult> {
    this.ensureView();
    let result = await openNewContactForm(this.driver(), this.stored.url);
    if (result.status === "ok") {
      // Understand this CRM's form: the broker's model reads the labels (never values).
      const read = await interpretForm(result.fields, { model: this.model?.() ?? null, cache: this.formReadings });
      console.log(`[crm] form read by ${read.by} in ${read.ms} ms${read.note ? ` (${read.note})` : ""}`);
      result = { ...result, fields: read.fields, readBy: read.by };
    }
    console.log(`[crm] new contact form → ${result.status} in ${result.ms} ms${result.status === "ok" ? ` (${result.fields.length} fields, ${result.fields.filter((f) => f.required).length} required)` : ""}`);
    if (result.status === "signed_out") {
      this.connection = "signed_out";
      this.emitStatus();
    }
    return result;
  }

  /** The broker pressed Save in Amor: fill the CRM's form and create the contact. */
  async createContact(input: { values: FillValue[]; name: string }): Promise<CreateContactResult> {
    this.ensureView();
    const result = await createContactInCrm(this.driver(), { baseUrl: this.stored.url, values: input.values, name: input.name });
    console.log(`[crm] create contact → ${result.status} in ${result.ms} ms`);
    return result;
  }

  // ——— save the call back into an existing record ———

  /** The broker pressed Save at hang-up: write the ticked changes, the follow-up task and the call note. */
  async updateRecord(input: UpdateRecordRequest): Promise<UpdateRecordResult> {
    this.cancel();
    this.ensureView();
    const result = await updateRecordInCrm(this.driver(), input);
    console.log(
      `[crm] update record → fields:${result.fields.status} task:${result.task.status} note:${result.note.status} in ${result.ms} ms`,
    );
    return result;
  }

  destroy(): void {
    this.cancel();
    if (this.view && !this.view.webContents.isDestroyed()) this.view.webContents.close();
    this.view = null;
  }
}

function safeOrigin(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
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
async function runInPage(wc: WebContents, script: string, retried = false): Promise<unknown> {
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
      return runInPage(wc, script, true);
    }
    return out;
  } catch (err) {
    if (!retried && /context|destroyed|navigat/i.test(String(err))) {
      await waitForLoad(wc, 6000);
      return runInPage(wc, script, true);
    }
    throw err;
  } finally {
    if (onNav) wc.removeListener("did-start-navigation", onNav as never);
  }
}
