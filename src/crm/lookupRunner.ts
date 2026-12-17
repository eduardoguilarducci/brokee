/**
 * Find the caller in whatever web CRM is open: the CRM-agnostic lookup loop.
 *
 * Runs in Electron's main process against Amor's CRM view, and in tests against
 * Playwright pages. It only talks to the page through a PageDriver, so it knows
 * nothing about Electron or any specific CRM.
 *
 * Speed: no model and no screenshots. Each step is one in-page call that returns
 * as soon as the caller's number shows up (MutationObserver), and a recipe saved
 * per CRM (search box + the phone spelling that worked) is tried first next time.
 */
import {
  decideMatch,
  nameSearchVariants,
  looseNameQueries,
  normalizeName,
  type CallerIdentity,
  type CrmCandidate,
  type ScoredCandidate,
} from "./callerMatch";
import type {
  PageCommand,
  PageNavLink,
  PageProbe,
  PageRecord,
  PageSearchResult,
} from "./pageAgent";
import { nationalDigits, phoneQueries, type PhoneQueryKind } from "./phone";

export interface PageDriver {
  /**
   * Run one page-agent command in the CRM page. If the page navigates while the
   * command runs, the driver waits for the new page and retries the command once
   * (all commands are safe to repeat).
   */
  run(cmd: PageCommand): Promise<unknown>;
  /** Load a URL and resolve once the page has loaded. */
  load(url: string): Promise<void>;
  /** Resolve once any in-flight navigation has finished (or right away). */
  waitForLoad(timeoutMs?: number): Promise<void>;
  currentUrl(): string;
}

/** What Amor remembers about a CRM after a successful lookup ("recorded lookup"). */
export type CrmRecipe = {
  origin: string;
  inputSelector: string | null;
  phoneKind: PhoneQueryKind | null;
  /** Page the search box lives on, when it isn't on every page. */
  searchPageUrl: string | null;
  /** The search runs on Enter / submit rather than as you type. */
  submitWithEnter?: boolean;
  updatedAt: string;
};

export type LookupStepId = "open_crm" | "search" | "match" | "open_record" | "read_record";

export type LookupStep = {
  id: LookupStepId;
  label: string;
  state: "active" | "done" | "failed" | "skipped";
  ms?: number;
};

export type CrmRecordSummary = {
  name: string;
  url: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  dateOfBirth: string | null;
  fields: Array<{ label: string; value: string }>;
  excerpt: string;
};

export type LookupOutcome =
  | { status: "found"; basis: "phone+name" | "phone" | "name" | "email"; record: CrmRecordSummary; candidate: ScoredCandidate }
  | { status: "ambiguous"; candidates: ScoredCandidate[] }
  | { status: "not_found"; tried: string[] }
  | { status: "signed_out"; url: string }
  | { status: "no_search"; url: string }
  | { status: "error"; message: string };

export type LookupResult = LookupOutcome & {
  steps: LookupStep[];
  totalMs: number;
  /** Updated recipe to save when the lookup found someone. */
  recipe: CrmRecipe | null;
  query: string | null;
  /** Set when the lookup ran through the navigation engine (AMOR_NAV_ENGINE). */
  engine?: { strategy: string | null; reused: boolean; llmCalls: number };
};

export type LookupRequest = {
  baseUrl: string;
  who: CallerIdentity;
  recipe?: CrmRecipe | null;
  /** Hard stop for the whole lookup. */
  deadlineMs?: number;
  /** The phone was already searched on this call: go straight to name and email. */
  skipPhone?: boolean;
  /** Open the record when found (false = only identify). */
  openRecord?: boolean;
  onStep?: (steps: LookupStep[]) => void;
  /** Stop early (call ended, a newer lookup started). */
  isCancelled?: () => boolean;
  /** The broker can see the CRM: highlight the search box and the result Amor opens (no added delay). */
  watch?: () => boolean;
};

const STEP_LABELS: Record<LookupStepId, string> = {
  open_crm: "Open your CRM",
  search: "Search by phone or name",
  match: "Match the caller",
  open_record: "Open the record",
  read_record: "Read the record",
};

function originOf(url: string): string {
  try {
    return new URL(url).origin;
  } catch {
    return url;
  }
}

/** Same CRM: same origin, and under the configured path (e.g. https://host/crm/). */
export function withinCrm(url: string, baseUrl: string): boolean {
  try {
    const u = new URL(url);
    const b = new URL(baseUrl);
    if (u.origin !== b.origin) return false;
    const prefix = b.pathname.endsWith("/") ? b.pathname : `${b.pathname}/`;
    return b.pathname === "/" || u.pathname === b.pathname || u.pathname.startsWith(prefix);
  } catch {
    return false;
  }
}

function pick(fields: Array<{ label: string; value: string }>, re: RegExp): string | null {
  return fields.find((f) => re.test(f.label))?.value ?? null;
}

export function summarizeRecord(rec: PageRecord, fallbackName: string): CrmRecordSummary {
  const fields = rec.fields;
  return {
    name: rec.name || pick(fields, /^(full )?name$/i) || fallbackName,
    url: rec.url,
    phone: pick(fields, /phone|mobile|cell/i) || rec.phones[0] || null,
    email: pick(fields, /e-?mail/i),
    address: pick(fields, /address/i) || pick(fields, /^street$/i),
    dateOfBirth: pick(fields, /date of birth|^dob$|birth ?date/i),
    fields,
    excerpt: rec.excerpt,
  };
}

/** Give a click or Enter a moment to start a navigation, then wait for it to finish. */
export async function settlePage(driver: PageDriver): Promise<void> {
  await new Promise((r) => setTimeout(r, 60));
  await driver.waitForLoad(5000);
}

export async function findCallerInCrm(driver: PageDriver, req: LookupRequest): Promise<LookupResult> {
  const t0 = Date.now();
  const deadline = t0 + (req.deadlineMs ?? 15_000);
  const steps: LookupStep[] = (Object.keys(STEP_LABELS) as LookupStepId[]).map((id) => ({
    id,
    label: STEP_LABELS[id],
    state: "skipped",
  }));
  let stepStart = Date.now();
  const mark = (id: LookupStepId, state: LookupStep["state"]) => {
    const s = steps.find((x) => x.id === id)!;
    if (state === "active") stepStart = Date.now();
    else s.ms = Date.now() - stepStart;
    s.state = state;
    req.onStep?.(steps.map((x) => ({ ...x })));
  };
  const done = (outcome: LookupOutcome, recipe: CrmRecipe | null = null, query: string | null = null): LookupResult => {
    for (const s of steps) if (s.state === "active") s.state = outcome.status === "found" ? "done" : "failed";
    req.onStep?.(steps.map((x) => ({ ...x })));
    return { ...outcome, steps, totalMs: Date.now() - t0, recipe, query };
  };
  const cancelled = () => Boolean(req.isCancelled?.()) || Date.now() > deadline;
  const run = async <T>(cmd: PageCommand) => {
    // Watching adds no delay: Amor only rings the box and the result it uses.
    if ((cmd.op === "search" || cmd.op === "open") && req.watch?.()) cmd = { ...cmd, visible: true };
    return (await driver.run(cmd)) as T;
  };

  try {
    // ——— 1. Make sure the CRM is open, signed in, and has a search box ———
    mark("open_crm", "active");
    const base = originOf(req.baseUrl);
    if (!withinCrm(driver.currentUrl(), req.baseUrl)) await driver.load(req.baseUrl);
    else await driver.waitForLoad(3000);

    let probe = await run<PageProbe>({ op: "probe" });
    if (!probe.ready) {
      await driver.waitForLoad(4000);
      probe = await run<PageProbe>({ op: "probe" });
    }
    if (probe.signedOut) return done({ status: "signed_out", url: probe.url });

    if (probe.inputs.length === 0 && req.recipe?.searchPageUrl) {
      await driver.load(req.recipe.searchPageUrl);
      probe = await run<PageProbe>({ op: "probe" });
    }
    if (probe.inputs.length === 0 && driver.currentUrl() !== req.baseUrl) {
      await driver.load(req.baseUrl);
      probe = await run<PageProbe>({ op: "probe" });
    }
    if (probe.inputs.length === 0) {
      // No search box here: look for the CRM's Contacts / Clients / Search page.
      const links = await run<PageNavLink[]>({ op: "nav" });
      for (const link of links.slice(0, 3)) {
        await run({ op: "clickNav", ref: link.ref });
        await settlePage(driver);
        probe = await run<PageProbe>({ op: "probe" });
        if (probe.signedOut) return done({ status: "signed_out", url: probe.url });
        if (probe.inputs.length > 0) break;
      }
    }
    if (probe.inputs.length === 0) return done({ status: "no_search", url: driver.currentUrl() });
    const searchPageUrl = driver.currentUrl();
    mark("open_crm", "done");

    // ——— 2. Search: recorded spelling first, then other phone spellings, then names ———
    mark("search", "active");
    const who = req.who;
    const phoneDigits = who.phone ? nationalDigits(who.phone) : null;
    const nameTokens = [who.firstName, who.lastName].map((n) => normalizeName(n)).filter((n) => n.length > 1);
    type Q = { text: string; phoneKind: PhoneQueryKind | null; loose?: boolean; email?: boolean };
    const recipeKind = req.recipe?.phoneKind ?? null;
    const phoneQs: Q[] = who.phone && !req.skipPhone
      ? phoneQueries(who.phone)
          .filter((q) => q.kind !== "e164" && q.kind !== "dotted")
          .sort((a, b) => Number(b.kind === recipeKind) - Number(a.kind === recipeKind))
          .map((q) => ({ text: q.text, phoneKind: q.kind }))
      : [];
    // A recorded CRM is known to find numbers in its recorded spelling: if that
    // finds nobody, the number isn't there, so go straight to the name.
    const phoneFirst = recipeKind && phoneQs[0]?.phoneKind === recipeKind ? phoneQs.slice(0, 1) : phoneQs.slice(0, 2);
    const phoneRest = recipeKind && phoneQs[0]?.phoneKind === recipeKind ? [] : phoneQs.slice(2);
    const nameQs: Q[] = nameSearchVariants(who).map((text) => ({ text, phoneKind: null }));
    // Two common phone spellings, then the full name, then the rarer spellings, then the surname.
    const email = who.email?.trim().toLowerCase() || null;
    const emailQs: Q[] = email && email.includes("@") ? [{ text: email, phoneKind: null, email: true }] : [];
    const looseQs: Q[] = looseNameQueries(who).map((text) => ({ text, phoneKind: null, loose: true }));
    const queries: Q[] = [...phoneFirst, ...nameQs.slice(0, 1), ...emailQs, ...phoneRest, ...nameQs.slice(1), ...looseQs];
    const seenQ = new Set<string>();
    const ordered = queries.filter((q) => (seenQ.has(q.text) ? false : (seenQ.add(q.text), true)));

    let inputSelector = req.recipe?.inputSelector ?? probe.inputs[0]?.selector ?? null;
    let submitWithEnter = Boolean(req.recipe?.submitWithEnter);
    const tried: string[] = [];
    for (const q of ordered) {
      if (cancelled()) return done({ status: "error", message: "cancelled" });
      tried.push(q.text);
      // A prefix query keeps every row that has the prefix; the match step decides.
      const toks = q.loose || q.email ? [q.text.toLowerCase()] : nameTokens;
      let res = await run<PageSearchResult>({
        op: "search",
        query: q.text,
        inputSelector,
        phoneDigits,
        nameTokens: toks,
        timeoutMs: 2500,
        submitWithEnter,
      });
      if (res.error === "no_search_box") {
        // Navigated away (e.g. a results page): go back to the search page once.
        await driver.load(searchPageUrl);
        res = await run<PageSearchResult>({ op: "search", query: q.text, inputSelector: null, phoneDigits, nameTokens: toks, timeoutMs: 2500 });
        if (res.error) continue;
      }
      if (res.pressedEnter) {
        submitWithEnter = true;
        await settlePage(driver);
        res = { ...res, ...(await run<PageSearchResult>({ op: "collect", phoneDigits, nameTokens: toks })), pressedEnter: true };
      }
      if (res.inputSelector) inputSelector = res.inputSelector;

      let decision = decideMatch(res.candidates as CrmCandidate[], who);
      if (q.loose) {
        // A prefix search lists many people: keep only whole-name matches.
        const full = decision.ranked.filter((c) => c.nameMatch === "full");
        decision = full.length === 0 ? { kind: "none", ranked: [] } : decideMatch(full, who);
      }
      if (decision.kind === "none") continue;
      mark("search", "done");
      mark("match", "active");

      if (decision.kind === "ambiguous") {
        mark("match", "failed");
        return done({ status: "ambiguous", candidates: decision.tied }, null, q.text);
      }
      mark("match", "done");

      const recipe: CrmRecipe = {
        origin: base,
        inputSelector,
        phoneKind: q.phoneKind ?? req.recipe?.phoneKind ?? null,
        searchPageUrl: originOf(searchPageUrl) === base ? searchPageUrl : null,
        submitWithEnter,
        updatedAt: new Date().toISOString(),
      };
      if (req.openRecord === false) {
        return done(
          {
            status: "found",
            basis: decision.basis,
            candidate: decision.best,
            record: { name: decision.best.title, url: driver.currentUrl(), phone: decision.best.phones[0] ?? null, email: null, address: null, dateOfBirth: null, fields: [], excerpt: decision.best.text },
          },
          recipe,
          q.text,
        );
      }

      // ——— 3. Open and read the record ———
      mark("open_record", "active");
      const before = driver.currentUrl();
      if (decision.best.href && originOf(decision.best.href) === base && !/^javascript:/i.test(decision.best.href)) {
        // A real link: clicking keeps SPA routing (no full reload); fall back to loading it.
        const opened = (await run<{ ok: boolean }>({ op: "open", ref: decision.best.ref })) || { ok: false };
        if (!opened.ok) await driver.load(decision.best.href);
      } else {
        await run({ op: "open", ref: decision.best.ref });
      }
      await settlePage(driver);
      mark("open_record", "done");

      mark("read_record", "active");
      const rec = await run<PageRecord>({ op: "record" });
      const record = summarizeRecord(rec, decision.best.title);
      if (driver.currentUrl() === before && !record.name) {
        mark("read_record", "failed");
      } else {
        mark("read_record", "done");
      }
      return done({ status: "found", basis: decision.basis, record, candidate: decision.best }, recipe, q.text);
    }
    mark("search", "done");
    mark("match", "failed");
    return done({ status: "not_found", tried });
  } catch (err) {
    return done({ status: "error", message: err instanceof Error ? err.message : String(err) });
  }
}
