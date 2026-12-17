/**
 * Deterministic action executor.
 *
 * Runs declarative workflow steps (never model-written code) through the
 * in-page runtime in as few round trips as possible:
 *  - consecutive fills/selects/checks go in one batch;
 *  - a click or Enter ends the batch (it may navigate), then the executor waits
 *    for the app (load + DOM settle) and continues;
 *  - each batch carries the stateVersion it was planned against, so a page that
 *    changed meaningfully in between is refused ("stale") instead of acted on blind.
 *
 * Safety: consequential clicks (save / submit / send / delete / pay / bind) ask
 * for approval unless the request was pre-approved; each consequential action
 * runs at most once per request (idempotency key); a cancelled or superseded
 * request stops before its next round trip and never runs another action.
 */
import type { NavDriver } from "./observation";
import type { PageAction, PageCondition, PageLocator, PageRunResult } from "./pageRuntime";
import { synonymsFor } from "./semantic";
import type { Action, ActionResult, Condition, Locator, NavigationEvent, ValueRef, WorkflowStep } from "./types";

export class CancelToken {
  private reasonText: string | null = null;
  constructor(readonly generation: number) {}
  cancel(reason: string) {
    if (!this.reasonText) this.reasonText = reason;
  }
  get cancelled(): boolean {
    return this.reasonText !== null;
  }
  get reason(): string {
    return this.reasonText ?? "";
  }
}

/** Per-stage timing (agent-controlled vs time the application took). */
export class StageClock {
  readonly stages: Record<string, number> = {};
  async time<T>(stage: string, fn: () => Promise<T>): Promise<T> {
    const t = performance.now();
    try {
      return await fn();
    } finally {
      this.add(stage, performance.now() - t);
    }
  }
  add(stage: string, ms: number) {
    this.stages[stage] = Math.round((this.stages[stage] ?? 0) + ms);
  }
}

export type ExecContext = {
  requestId: string;
  driver: NavDriver;
  inputs: Record<string, string>;
  token: CancelToken;
  deadline: number;
  preApproved: boolean;
  approve: (summary: string) => Promise<boolean>;
  emit: (e: NavigationEvent) => void;
  /** Idempotency keys of consequential actions already performed in this request. */
  done: Set<string>;
  clock: StageClock;
};

export type ResolvedTarget = { step: number; action: number; label: string; role: string; css?: string };

export type StepRun = {
  ok: boolean;
  /** Step and action where it stopped (when !ok). */
  stepIndex: number;
  actionIndex: number;
  error?: string;
  results: ActionResult[];
  read: Record<string, string>;
  resolved: ResolvedTarget[];
  actions: number;
  duplicatesPrevented: number;
  approvalsAsked: number;
};

const CONSEQUENTIAL = /\b(save|submit|send|delete|remove|pay|purchase|bind|issue|confirm|create|finish|sign)\b/i;

export function isConsequential(a: Action): boolean {
  if (a.kind !== "click" && a.kind !== "press") return false;
  if (a.kind === "click" && a.consequential) return true;
  const words = [a.locator.label, a.locator.text, ...(a.locator.altLabels ?? [])].filter(Boolean).join(" ");
  return a.kind === "click" && CONSEQUENTIAL.test(words);
}

export function toPageLocator(l: Locator): PageLocator {
  return {
    ref: l.ref,
    role: l.role,
    label: l.label,
    altLabels: l.altLabels,
    synonyms: l.concept ? synonymsFor(l.concept) : undefined,
    name: l.name,
    placeholder: l.placeholder,
    text: l.text,
    css: l.css,
  };
}

function bindValue(v: ValueRef, inputs: Record<string, string>): string | undefined {
  return "literal" in v ? v.literal : inputs[v.input];
}

export function toPageCondition(c: Condition, inputs: Record<string, string>): PageCondition | null {
  switch (c.kind) {
    case "element_present":
    case "element_absent":
      return { kind: c.kind, locator: toPageLocator(c.locator) };
    case "field_has_value": {
      const value = bindValue(c.value, inputs);
      return value === undefined ? null : { kind: c.kind, locator: toPageLocator(c.locator), value };
    }
    default:
      return c;
  }
}

/** Bind one action to this request. undefined = skip (optional input not given). */
function bindAction(a: Action, inputs: Record<string, string>): PageAction | undefined | "host" {
  switch (a.kind) {
    case "navigate":
    case "request_human":
      return "host";
    case "fill":
    case "select": {
      const value = bindValue(a.value, inputs);
      if (value === undefined || value === "") return undefined;
      return { kind: a.kind, locator: toPageLocator(a.locator), value };
    }
    case "check":
      return { kind: "check", locator: toPageLocator(a.locator), checked: a.checked };
    case "click":
      return { kind: "click", locator: toPageLocator(a.locator) };
    case "press":
      return { kind: "press", locator: toPageLocator(a.locator), key: a.key };
    case "wait_for":
    case "verify": {
      const condition = toPageCondition(a.condition, inputs);
      if (!condition) return undefined;
      return a.kind === "wait_for" ? { kind: "wait_for", condition, timeoutMs: a.timeoutMs } : { kind: "verify", condition };
    }
    case "read":
      return { kind: "read", into: a.into, locator: a.locator ? toPageLocator(a.locator) : undefined };
  }
}

function describe(a: Action): string {
  if (a.kind === "click" || a.kind === "press") return `${a.kind === "click" ? "Click" : `Press ${a.key} in`} "${a.locator.label || a.locator.text || a.locator.concept || "control"}"`;
  return a.kind;
}

function sameDocument(a: string, b: string): boolean {
  try {
    const x = new URL(a);
    const y = new URL(b);
    return x.origin === y.origin && x.pathname === y.pathname && x.search === y.search;
  } catch {
    return a === b;
  }
}

/** Wait for the app after an action that may navigate or re-render. */
export async function settleApp(ctx: Pick<ExecContext, "driver" | "clock">, maxMs = 1500): Promise<void> {
  await ctx.clock.time("app_wait", async () => {
    await new Promise((r) => setTimeout(r, 40));
    await ctx.driver.waitForLoad(5000);
    await ctx.driver.exec({ op: "settle", maxMs, quietMs: 100 });
  });
}

/**
 * After a click/Enter: wait until the page's meaningful state moves off the
 * version it had before the action (navigation, re-render, errors), then let it
 * settle. Bounded, so a click that changes nothing costs at most maxMs.
 */
export async function waitForChange(ctx: Pick<ExecContext, "driver" | "clock">, before: string, maxMs = 1500): Promise<void> {
  await ctx.clock.time("app_wait", async () => {
    const until = performance.now() + maxMs;
    await new Promise((r) => setTimeout(r, 30));
    while (performance.now() < until) {
      await ctx.driver.waitForLoad(Math.max(100, until - performance.now()));
      const o = (await ctx.driver.exec({ op: "observe", maxElements: 1 })) as { stateVersion?: string } | null;
      if (o?.stateVersion && o.stateVersion !== before) break;
      await new Promise((r) => setTimeout(r, 50));
    }
    await ctx.driver.exec({ op: "settle", maxMs: 600, quietMs: 80 });
  });
}

/** Check a condition on the live page (one round trip). */
export async function checkCondition(ctx: ExecContext, c: Condition): Promise<boolean> {
  const pc = toPageCondition(c, ctx.inputs);
  if (!pc) return true;
  const r = (await ctx.driver.exec({ op: "run", actions: [{ kind: "verify", condition: pc }] })) as PageRunResult;
  return Boolean(r?.results?.[0]?.ok);
}

export async function executeSteps(ctx: ExecContext, steps: WorkflowStep[], startAt = 0): Promise<StepRun> {
  const run: StepRun = { ok: true, stepIndex: 0, actionIndex: 0, results: [], read: {}, resolved: [], actions: 0, duplicatesPrevented: 0, approvalsAsked: 0 };
  const fail = (stepIndex: number, actionIndex: number, error: string): StepRun => ({ ...run, ok: false, stepIndex, actionIndex, error });
  let batchSeq = 0;

  for (let si = startAt; si < steps.length; si++) {
    const step = steps[si];
    if (ctx.token.cancelled) return fail(si, 0, "cancelled");
    if (Date.now() > ctx.deadline) return fail(si, 0, "timeout");
    if (step.when && !(await ctx.clock.time("execute", () => checkCondition(ctx, step.when!)))) continue;

    let ai = 0;
    while (ai < step.actions.length) {
      if (ctx.token.cancelled) return fail(si, ai, "cancelled");
      if (Date.now() > ctx.deadline) return fail(si, ai, "timeout");
      const action = step.actions[ai];

      // Host-side actions.
      if (action.kind === "navigate") {
        if (!sameDocument(ctx.driver.currentUrl(), action.url)) {
          await ctx.clock.time("app_wait", () => ctx.driver.load(action.url));
        }
        run.actions += 1;
        ai += 1;
        continue;
      }
      if (action.kind === "request_human") return fail(si, ai, `human:${action.reason}`);

      // Gather a batch: everything up to and including the next click/press.
      const batch: Array<{ ai: number; pa: PageAction }> = [];
      let j = ai;
      for (; j < step.actions.length; j++) {
        const a = step.actions[j];
        if (a.kind === "navigate" || a.kind === "request_human") break;
        const bound = bindAction(a, ctx.inputs);
        if (bound === undefined || bound === "host") continue;
        if (isConsequential(a)) {
          const key = `${ctx.requestId}:${si}:${j}`;
          if (ctx.done.has(key)) {
            run.duplicatesPrevented += 1;
            continue;
          }
          if (!ctx.preApproved) {
            // Run what comes before it first, then ask.
            if (batch.length) break;
            run.approvalsAsked += 1;
            const ok = await ctx.clock.time("approval", () => ctx.approve(describe(a)));
            if (ctx.token.cancelled) return fail(si, j, "cancelled");
            if (!ok) return fail(si, j, "denied");
          }
          ctx.done.add(key);
        }
        batch.push({ ai: j, pa: bound });
        if (a.kind === "click" || a.kind === "press") {
          j += 1;
          break;
        }
      }
      if (!batch.length) {
        ai = Math.max(j, ai + 1);
        continue;
      }

      const batchId = `${ctx.requestId}_b${++batchSeq}`;
      ctx.emit({ type: "ActionBatchDispatched", batchId, actions: batch.length });
      const remaining = Math.max(200, ctx.deadline - Date.now());
      const res = (await ctx.clock.time("execute", () =>
        ctx.driver.exec({ op: "run", actions: batch.map((b) => b.pa), deadlineMs: remaining }),
      )) as PageRunResult & { error?: string };
      // A newer request took over while we waited: drop this result, act no further.
      if (ctx.token.cancelled) return fail(si, ai, "cancelled");
      if (!res || res.error || !Array.isArray(res.results)) return fail(si, ai, res?.error ?? "no_result");

      for (const r of res.results) {
        const origin = batch[r.index];
        const result: ActionResult = { ...r, index: origin?.ai ?? r.index, kind: (origin ? step.actions[origin.ai].kind : r.kind) as Action["kind"], change: r.change as ActionResult["change"] };
        run.results.push(result);
        run.actions += 1;
        if (r.read) Object.assign(run.read, r.read);
        if (r.resolved && origin) run.resolved.push({ step: si, action: origin.ai, ...r.resolved });
        ctx.emit({ type: r.ok ? "ActionCompleted" : "ActionFailed", batchId, result });
        if (!r.ok) return fail(si, origin?.ai ?? ai, r.error ?? "failed");
      }
      if (res.results.length < batch.length && !res.yielded) return fail(si, ai, "incomplete");
      if (res.yielded) await waitForChange(ctx, res.stateVersion);
      ai = j;
    }

    if (step.expect?.length) {
      for (const c of step.expect) {
        const ok = await ctx.clock.time("validate", () => checkCondition(ctx, c));
        if (!ok) return fail(si, step.actions.length, `expect_failed:${c.kind}`);
      }
    }
  }
  return run;
}
