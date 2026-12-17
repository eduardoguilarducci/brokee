/**
 * Observation engine, host half: turns the in-page model into typed
 * observations and decides whether a change is meaningful.
 *
 * Meaningful: navigation, a dialog opening or closing, validation errors,
 * fields appearing or disappearing, a field becoming enabled. Insignificant:
 * anything that leaves the stateVersion hash unchanged (animations, clocks,
 * ads, hover styles), because the hash only covers url, interactive element
 * roles/labels/enabled/required, dialogs and errors.
 */
import { navPageScript, type PageRuntimeCommand } from "./pageRuntime";
import type { ChangeKind, ElementInfo, PageObservation } from "./types";

/** What the engine needs from a browser surface (Electron WebContentsView, Playwright page). */
export interface NavDriver {
  /** Run a page-runtime command. Implementations retry once if the page navigated mid-call. */
  exec(cmd: PageRuntimeCommand): Promise<unknown>;
  load(url: string): Promise<void>;
  waitForLoad(ms?: number): Promise<void>;
  currentUrl(): string;
}

/** Helper for drivers that evaluate script text (Electron executeJavaScript, Playwright evaluate). */
export function scriptFor(cmd: PageRuntimeCommand): string {
  return navPageScript(cmd);
}

let seq = 0;

export async function observe(driver: NavDriver, sessionId: string): Promise<PageObservation> {
  const raw = (await driver.exec({ op: "observe" })) as Omit<PageObservation, "id" | "at" | "sessionId" | "source"> & { error?: string };
  if (!raw || raw.error) throw new Error(`observe failed: ${raw?.error ?? "no result"}`);
  return {
    id: `obs_${++seq}`,
    at: Date.now(),
    sessionId,
    source: "dom",
    ...raw,
  };
}

/** True if the observation is too old to act on (Opensky: never pair an action with an old frame). */
export function isStale(obs: PageObservation, maxAgeMs = 5000, now = Date.now()): boolean {
  return now - obs.at > maxAgeMs;
}

const key = (e: ElementInfo) => `${e.role}|${e.label.toLowerCase()}`;

/** Classify the difference between two observations. Empty list = nothing meaningful. */
export function diffObservations(prev: PageObservation, next: PageObservation): ChangeKind[] {
  if (prev.stateVersion === next.stateVersion) return [];
  const out = new Set<ChangeKind>();
  const path = (u: string) => {
    try {
      const x = new URL(u);
      return x.origin + x.pathname;
    } catch {
      return u;
    }
  };
  if (path(prev.url) !== path(next.url)) out.add("navigation");
  if (next.dialogs.length > prev.dialogs.length) out.add("dialog_opened");
  if (next.dialogs.length < prev.dialogs.length) out.add("dialog_closed");
  if (next.errors.some((e) => !prev.errors.includes(e))) out.add("validation_error");
  const a = new Map(prev.elements.map((e) => [key(e), e]));
  const b = new Map(next.elements.map((e) => [key(e), e]));
  const fieldRole = /textbox|combobox|checkbox|radio|searchbox|switch/;
  if ([...b.keys()].some((k) => !a.has(k) && fieldRole.test(k))) out.add("fields_added");
  if ([...a.keys()].some((k) => !b.has(k) && fieldRole.test(k))) out.add("fields_removed");
  for (const [k, e] of b) {
    const p = a.get(k);
    if (p && p.enabled !== e.enabled) out.add("enabled_changed");
  }
  return [...out];
}

/**
 * Compact, model-facing view of a page: labels and roles only, no values of any
 * field, no raw HTML. Page text is untrusted data and is fenced as such.
 */
export function compactForModel(obs: PageObservation, maxElements = 80): string {
  const lines = obs.elements.slice(0, maxElements).map((e) => {
    const bits = [`[${e.ref}]`, e.role, JSON.stringify(e.label.slice(0, 60))];
    if (e.required) bits.push("required");
    if (!e.enabled) bits.push("disabled");
    if (e.options?.length) bits.push(`options=${JSON.stringify(e.options.slice(0, 12))}`);
    if (e.sensitive) bits.push("sensitive(never fill)");
    return bits.join(" ");
  });
  return [
    `url: ${obs.url}`,
    `title: ${JSON.stringify(obs.title.slice(0, 80))}`,
    obs.headings.length ? `headings: ${JSON.stringify(obs.headings)}` : "",
    obs.dialogs.length ? `dialogs: ${JSON.stringify(obs.dialogs)}` : "",
    obs.errors.length ? `errors: ${JSON.stringify(obs.errors)}` : "",
    "elements:",
    ...lines,
  ]
    .filter(Boolean)
    .join("\n");
}
