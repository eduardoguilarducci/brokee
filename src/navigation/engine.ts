/**
 * Navigation Gateway + engine.
 *
 * One entry point for every navigation request (text, voice, Navigator UI,
 * agents, workflows, background jobs, calls). Requests are asynchronous: the
 * caller gets a handle with live events, the final outcome, and cancel().
 *
 * Lifecycle (observable state machine):
 *   understanding_intent → resolving_application → observing →
 *   checking_known_workflows → (executing | discovering → planning → executing)
 *   → validating → completed, with recovering / awaiting_approval /
 *   human_controlled / interrupted / failed / cancelled on the way.
 *
 * Interruption is first class: each browser surface runs one request at a
 * time; a new request on the same surface supersedes the old one, whose token
 * is cancelled so none of its pending actions can run.
 */
import { BUSINESS_WORKFLOWS, missingInputs } from "./business";
import { CancelToken, StageClock, checkCondition, executeSteps, settleApp, isConsequential, type ExecContext, type StepRun } from "./executor";
import { diffObservations, observe, type NavDriver } from "./observation";
import { fillableConcepts, planPage, stepFromAssignments, type FieldResolver } from "./planner";
import { normLabel } from "./semantic";
import type { ApiConnector, RealtimeVisualProvider } from "./providers";
import { appIdOf, type WorkflowRegistry } from "./registry";
import { route } from "./router";
import { NavigationTelemetry } from "./telemetry";
import type {
  Action,
  Condition,
  NavigationEvent,
  NavigationOutcome,
  NavigationRequest,
  NavigationState,
  NavigationWorkflow,
  PageObservation,
  StrategyId,
  WorkflowStep,
} from "./types";

export type NavigationHandle = {
  id: string;
  outcome: Promise<NavigationOutcome>;
  cancel(reason?: string): void;
  subscribe(fn: (e: NavigationEvent) => void): () => void;
  state(): NavigationState;
};

/** Objective-specific runner (e.g. CRM caller lookup) that still goes through routing, registry and telemetry. */
export type ObjectiveHandler = (args: {
  request: NavigationRequest;
  driver: NavDriver;
  workflow: NavigationWorkflow | null;
  token: CancelToken;
  emit: (e: NavigationEvent) => void;
  clock: StageClock;
}) => Promise<{
  ok: boolean;
  output: Record<string, string>;
  message: string;
  /** Plan to remember (or the same plan when replay worked). */
  learned?: { steps: WorkflowStep[]; success: Condition[]; fingerprint: string } | null;
  replayed: boolean;
  llmCalls?: number;
}>;

export type EngineOptions = {
  registry: WorkflowRegistry;
  telemetry?: NavigationTelemetry;
  resolver?: FieldResolver | null;
  realtime?: RealtimeVisualProvider | null;
  api?: ApiConnector[];
  handlers?: Partial<Record<NavigationRequest["objective"], ObjectiveHandler>>;
  /** Someone can approve or take over (foreground). Background runs have no human. */
  humanAvailable?: boolean;
  approvalTimeoutMs?: number;
  humanTimeoutMs?: number;
  maxPages?: number;
};

type Pending = { resolve: (v: boolean) => void; timer: ReturnType<typeof setTimeout> };

const DEFAULT_DEADLINE = 30_000;

export class NavigationEngine {
  readonly telemetry: NavigationTelemetry;
  private readonly running = new Map<NavDriver, { id: string; token: CancelToken }>();
  private readonly inflight = new Map<string, NavigationHandle>();
  private readonly approvals = new Map<string, Pending>();
  private readonly humans = new Map<string, Pending>();
  private generation = 0;

  constructor(private readonly opts: EngineOptions) {
    this.telemetry = opts.telemetry ?? new NavigationTelemetry();
  }

  /** Answer an approval request (consequential action). Timeout counts as "no". */
  approve(approvalId: string, ok: boolean): boolean {
    const p = this.approvals.get(approvalId);
    if (!p) return false;
    clearTimeout(p.timer);
    this.approvals.delete(approvalId);
    p.resolve(ok);
    return true;
  }

  /** The broker finished (or gave up) what the engine handed over. */
  resumeFromHuman(requestId: string, done: boolean): boolean {
    const p = this.humans.get(requestId);
    if (!p) return false;
    clearTimeout(p.timer);
    this.humans.delete(requestId);
    p.resolve(done);
    return true;
  }

  request(req: NavigationRequest, driver: NavDriver): NavigationHandle {
    // Same request twice (double click, retry while in flight): one execution.
    const existing = this.inflight.get(req.id);
    if (existing) return existing;

    // One request per surface: the newer one wins, the older stops before its next action.
    const prev = this.running.get(driver);
    if (prev) prev.token.cancel(`superseded by ${req.id}`);
    const token = new CancelToken(++this.generation);
    this.running.set(driver, { id: req.id, token });

    const listeners = new Set<(e: NavigationEvent) => void>();
    const log: NavigationEvent[] = [];
    let state: NavigationState = "idle";
    const emit = (e: NavigationEvent) => {
      if (e.type === "StateChanged") state = e.state;
      log.push(e);
      for (const fn of listeners) fn(e);
    };
    const handle: NavigationHandle = {
      id: req.id,
      outcome: Promise.resolve(null as unknown as NavigationOutcome),
      cancel: (reason = "cancelled by user") => {
        token.cancel(reason);
        // Unblock anything waiting on a person.
        for (const [id, p] of this.approvals) if (id.startsWith(req.id)) this.approve(id, false);
        this.resumeFromHuman(req.id, false);
      },
      subscribe: (fn) => {
        log.forEach(fn);
        listeners.add(fn);
        return () => listeners.delete(fn);
      },
      state: () => state,
    };
    this.inflight.set(req.id, handle);
    handle.outcome = this.execute(req, driver, token, emit).finally(() => {
      this.inflight.delete(req.id);
      if (this.running.get(driver)?.token === token) this.running.delete(driver);
    });
    return handle;
  }

  private waitForPerson(map: Map<string, Pending>, key: string, timeoutMs: number, token: CancelToken): Promise<boolean> {
    if (token.cancelled) return Promise.resolve(false);
    return new Promise<boolean>((resolve) => {
      const timer = setTimeout(() => {
        map.delete(key);
        resolve(false);
      }, timeoutMs);
      map.set(key, { resolve, timer });
    });
  }

  private async execute(req: NavigationRequest, driver: NavDriver, token: CancelToken, emit: (e: NavigationEvent) => void): Promise<NavigationOutcome> {
    const t0 = performance.now();
    const clock = new StageClock();
    const deadline = Date.now() + (req.deadlineMs ?? DEFAULT_DEADLINE);
    const path: StrategyId[] = [];
    const m = { llmCalls: 0, tokens: 0, observations: 0, actions: 0, dup: 0, humans: 0, simulated: false };
    let workflow: NavigationWorkflow | null = null;
    let reused = false;
    let repaired = false;
    const setState = (s: NavigationState) => emit({ type: "StateChanged", state: s });
    const appId = req.target.appId ?? appIdOf(req.target.url);

    const finish = (ok: boolean, message: string, output: Record<string, string> = {}, forced?: "cancelled"): NavigationOutcome => {
      const st = forced ?? (token.cancelled ? "cancelled" : ok ? "completed" : "failed");
      setState(st);
      const outcome: NavigationOutcome = {
        requestId: req.id,
        ok: ok && st === "completed",
        state: st,
        strategy: path[path.length - 1] ?? null,
        path: [...path],
        workflowId: workflow?.id ?? null,
        workflowReused: reused,
        repaired,
        output,
        message: st === "cancelled" ? `Stopped: ${token.reason || "cancelled"}` : message,
        metrics: {
          totalMs: Math.round(performance.now() - t0),
          stages: clock.stages,
          llmCalls: m.llmCalls,
          tokens: m.tokens,
          observations: m.observations,
          actions: m.actions,
          duplicateActionsPrevented: m.dup,
          humanInterventions: m.humans,
        },
      };
      if (st === "cancelled") emit({ type: "NavigationInterrupted", reason: token.reason });
      emit({ type: "NavigationCompleted", outcome });
      this.telemetry.record(outcome, { objective: req.objective, appId, simulated: m.simulated });
      return outcome;
    };

    const look = async (): Promise<PageObservation> => {
      const obs = await clock.time("observe", () => observe(driver, req.id));
      m.observations += 1;
      emit({ type: "ObservationReceived", observationId: obs.id, stateVersion: obs.stateVersion, fingerprint: obs.fingerprint, elements: obs.elements.length, ms: obs.ms });
      return obs;
    };

    const ctx: ExecContext = {
      requestId: req.id,
      driver,
      inputs: { ...req.inputs },
      token,
      deadline,
      preApproved: Boolean(req.preApproved),
      done: new Set(),
      clock,
      emit,
      approve: async (summary) => {
        if (!this.opts.humanAvailable) return false;
        m.humans += 1;
        const approvalId = `${req.id}:approval:${m.humans}`;
        setState("awaiting_approval");
        emit({ type: "HumanInterventionRequested", reason: "approval", approvalId, summary });
        const ok = await this.waitForPerson(this.approvals, approvalId, this.opts.approvalTimeoutMs ?? 120_000, token);
        setState("executing");
        return ok;
      },
    };
    const absorb = (r: StepRun) => {
      m.actions += r.actions;
      m.dup += r.duplicatesPrevented;
    };

    try {
      emit({ type: "NavigationRequested", request: { ...req, inputs: Object.fromEntries(Object.keys(req.inputs).map((k) => [k, "•"])) } });
      setState("understanding_intent");
      const business = BUSINESS_WORKFLOWS[req.objective];
      if (!business) return finish(false, `Unknown objective ${req.objective}.`);
      const missing = missingInputs(req.objective, req.inputs);
      if (missing.length) return finish(false, `Missing input: ${missing.join("; ")}.`);

      setState("resolving_application");
      // Each request starts from its target (fresh form, no leftovers from the last run).
      // Objective handlers (CRM lookup) decide for themselves where to start.
      if (!this.opts.handlers?.[req.objective]) {
        await clock.time("app_wait", () => driver.load(req.target.url));
        await settleApp(ctx);
      }
      if (token.cancelled) return finish(false, "");

      setState("observing");
      let obs = await look();
      // Single-page apps render after "load": wait (bounded) for the form to appear.
      const hasFields = (o: PageObservation) => o.elements.some((e) => e.role === "textbox" || e.role === "combobox");
      for (let i = 0; i < 25 && !this.opts.handlers?.[req.objective] && !obs.signedOut && !hasFields(obs) && !token.cancelled; i++) {
        await clock.time("app_wait", () => new Promise((r) => setTimeout(r, 120)));
        obs = await look();
      }

      setState("checking_known_workflows");
      const scope = req.scope;
      workflow = this.opts.registry.match({ objective: req.objective, appId, scope, fingerprint: obs.fingerprint });
      const concepts = req.objective === "find_customer" ? [] : fillableConcepts(req.inputs);
      const gaps = workflow ? concepts.filter((c) => !workflow!.inputs.includes(c) && !(c === "full_name" && workflow!.inputs.includes("first_name"))) : [];
      if (workflow) emit({ type: "WorkflowMatched", workflowId: workflow.id, version: workflow.version, state: workflow.state });

      const api = this.opts.api?.find((a) => a.supports(req.objective, appId)) ?? null;
      const realtime = this.opts.realtime?.availability() ?? { ok: false, reason: "No realtime visual provider configured." };
      const choice = route({
        request: req,
        workflow,
        workflowGaps: gaps,
        observation: obs,
        apiAvailable: Boolean(api),
        resolverAvailable: Boolean(this.opts.resolver),
        resolverSimulated: Boolean(this.opts.resolver?.simulated),
        realtime,
        humanAvailable: Boolean(this.opts.humanAvailable),
      });
      emit({ type: "StrategySelected", choice });

      // ——— Objective handlers (CRM lookup) ———
      const handler = this.opts.handlers?.[req.objective];
      if (handler && !choice.order.includes("api") && choice.strategy !== "human") {
        const strategy: StrategyId = workflow ? "known_workflow" : "structured";
        path.push(strategy);
        setState(workflow ? "executing" : "discovering");
        const r = await handler({ request: req, driver, workflow, token, emit, clock });
        m.llmCalls += r.llmCalls ?? 0;
        if (token.cancelled) return finish(false, "");
        reused = Boolean(workflow && r.replayed);
        if (workflow) this.opts.registry.recordRun(workflow.id, { ok: r.ok && r.replayed, ms: performance.now() - t0, fingerprint: obs.fingerprint });
        if (r.ok && r.learned && (!workflow || !r.replayed)) {
          const learned = this.opts.registry.remember({
            objective: req.objective,
            appId,
            fingerprint: r.learned.fingerprint,
            scope: { orgId: scope.orgId, userId: scope.userId },
            inputs: [...new Set(r.learned.steps.flatMap((s) => s.actions.flatMap((a) => ("value" in a && "input" in a.value ? [a.value.input] : []))))],
            steps: r.learned.steps,
            success: r.learned.success,
            provenance: workflow ? "repaired" : "discovered_structured",
            parentId: workflow?.id ?? null,
            boundInputs: req.inputs,
            ms: performance.now() - t0,
          });
          repaired = Boolean(workflow);
          workflow = learned;
          emit({ type: "WorkflowDiscovered", workflowId: learned.id });
        }
        return finish(r.ok, r.message, r.output);
      }

      // ——— Generic strategies ———
      for (const strategy of choice.order) {
        if (token.cancelled) return finish(false, "");
        if (Date.now() > deadline) return finish(false, "Ran out of time.");

        if (strategy === "api" && api) {
          path.push("api");
          setState("executing");
          const ac = new AbortController();
          const r = await clock.time("execute", () => api.run(req, ac.signal));
          if (r.ok) return finish(true, r.message, r.output);
          continue;
        }

        if (strategy === "known_workflow" && workflow) {
          path.push("known_workflow");
          setState("executing");
          const wf = workflow;
          const replayStart = performance.now();
          let run = await this.runSteps(ctx, wf.steps, 0, look);
          absorb(run);
          if (token.cancelled) return finish(false, "");
          if (run.ok) {
            setState("validating");
            const ok = await this.validate(ctx, wf.success, emit);
            if (ok) {
              reused = true;
              this.opts.registry.recordRun(wf.id, { ok: true, ms: performance.now() - replayStart, fingerprint: obs.fingerprint });
              return finish(true, `Done by replaying saved workflow v${wf.version}.`);
            }
          }
          if (run.error === "denied") return finish(false, "The broker did not approve the final step.");
          // Self-healing from the failed step: repair it, keep the rest.
          if (run.error && /not_found|ambiguous|expect_failed|condition_failed|stale|state_changed/.test(run.error)) {
            setState("recovering");
            emit({ type: "WorkflowRepairRequested", workflowId: wf.id, stepIndex: run.stepIndex, reason: run.error });
            path.push("structured");
            const fixed = await this.repairStep(ctx, wf, run.stepIndex, look, m);
            if (fixed && !token.cancelled) {
              const steps = wf.steps.map((s, i) => (i === run.stepIndex ? fixed : s));
              run = await this.runSteps(ctx, steps, run.stepIndex, look);
              absorb(run);
              if (run.ok && (await this.validate(ctx, wf.success, emit))) {
                this.opts.registry.recordRun(wf.id, { ok: false, ms: performance.now() - replayStart });
                const next = this.opts.registry.remember({
                  objective: req.objective,
                  appId,
                  fingerprint: obs.fingerprint,
                  scope: { orgId: scope.orgId, userId: scope.userId },
                  inputs: wf.inputs,
                  steps,
                  success: wf.success,
                  provenance: "repaired",
                  parentId: wf.id,
                  boundInputs: req.inputs,
                  ms: performance.now() - replayStart,
                });
                workflow = next;
                reused = true;
                repaired = true;
                emit({ type: "WorkflowDiscovered", workflowId: next.id });
                return finish(true, `Done. The saved workflow needed a fix at step ${run.stepIndex + 1}; saved as v${next.version}.`);
              }
            }
          }
          this.opts.registry.recordRun(wf.id, { ok: false, ms: performance.now() - replayStart });
          workflow = null;
          // Start clean for the next strategy.
          await clock.time("app_wait", () => driver.load(req.target.url));
          await settleApp(ctx);
          obs = await look();
          continue;
        }

        if (strategy === "structured" || strategy === "adaptive_ai") {
          if (path.includes("structured") && strategy === "adaptive_ai") continue; // already escalated inside discovery
          path.push(strategy);
          const r = await this.discover(req, ctx, obs, look, m, strategy === "adaptive_ai" || Boolean(this.opts.resolver), path);
          if (token.cancelled) return finish(false, "");
          if (r.ok) {
            setState("validating");
            const success: Condition[] = business.submits ? [{ kind: "no_errors" }] : [];
            const valid = await this.validate(ctx, success, emit);
            if (!valid) return finish(false, "The application reported errors after saving.", {});
            const learned = this.opts.registry.remember({
              objective: req.objective,
              appId,
              fingerprint: r.fingerprint,
              scope: { orgId: scope.orgId, userId: scope.userId },
              inputs: r.placed,
              steps: r.steps,
              success,
              provenance: path.includes("adaptive_ai") ? "discovered_ai" : "discovered_structured",
              parentId: null,
              boundInputs: req.inputs,
              ms: performance.now() - t0,
            });
            workflow = learned;
            emit({ type: "WorkflowDiscovered", workflowId: learned.id });
            return finish(true, r.message);
          }
          if (r.error === "denied") return finish(false, "The broker did not approve the final step.");
          if (r.error === "cancelled") return finish(false, "");
          // Partial fill: give the rest to the broker, if someone is there.
          if (this.opts.humanAvailable && choice.order.includes("human")) {
            obs = await look();
            continue;
          }
          return finish(false, r.message);
        }

        if (strategy === "human") {
          if (!this.opts.humanAvailable) continue;
          path.push("human");
          m.humans += 1;
          setState("human_controlled");
          const reason = obs.signedOut ? "Please sign in to this application; Amor continues after." : "Amor could not finish this on its own. Please take over and tell Amor when done.";
          emit({ type: "HumanInterventionRequested", reason });
          const done = await this.waitForPerson(this.humans, req.id, this.opts.humanTimeoutMs ?? 300_000, token);
          if (done) return finish(true, "Finished by the broker.");
          return finish(false, "No one took over.");
        }
      }
      return finish(false, "No strategy could complete this request.");
    } catch (err) {
      return finish(false, `Navigation error: ${(err as Error)?.message ?? String(err)}`);
    }
  }

  private async validate(ctx: ExecContext, success: Condition[], emit: (e: NavigationEvent) => void): Promise<boolean> {
    if (!success.length) {
      emit({ type: "ValidationCompleted", ok: true, failed: [] });
      return true;
    }
    const failed: string[] = [];
    for (const c of success) if (!(await ctx.clock.time("validate", () => checkCondition(ctx, c)))) failed.push(c.kind);
    emit({ type: "ValidationCompleted", ok: failed.length === 0, failed });
    return failed.length === 0;
  }

  /** Rebuild one step from the live page: same inputs, new locators; old labels kept as alternates. */
  private async repairStep(
    ctx: ExecContext,
    wf: NavigationWorkflow,
    stepIndex: number,
    look: () => Promise<PageObservation>,
    m: { llmCalls: number; tokens: number; simulated: boolean },
  ): Promise<WorkflowStep | null> {
    const step = wf.steps[stepIndex];
    if (!step) return null;
    const obs = await look();
    const inputsInStep = step.actions.flatMap((a) => ("value" in a && "input" in a.value ? [a.value.input] : []));
    const plan = planPage(obs, ctx.inputs, { remaining: inputsInStep });
    let fills = plan.step.actions;
    if (plan.unmapped.length && this.opts.resolver) {
      const res = await ctx.clock.time("plan", () => this.opts.resolver!.resolve({ objective: wf.objective, inputNames: plan.unmapped, observation: obs }));
      m.llmCalls += res.llmCalls;
      m.tokens += res.tokens;
      m.simulated ||= res.simulated;
      fills = [...fills, ...stepFromAssignments(obs, res.assignments)];
    }
    const placed = new Set(fills.map((a) => ("value" in a && "input" in a.value ? a.value.input : "")));
    if (inputsInStep.some((i) => !placed.has(i) && (ctx.inputs[i] ?? "") !== "")) return null;
    // Keep old labels as alternates so either version of the app resolves.
    const oldLabel = new Map(step.actions.flatMap((a) => ("value" in a && "input" in a.value && "locator" in a ? [[a.value.input, a.locator]] : [])) as Array<[string, Action extends { locator: infer L } ? L : never]>);
    fills = fills.map((a) => {
      if (!("value" in a) || !("input" in a.value) || !("locator" in a)) return a;
      const prev = oldLabel.get(a.value.input) as { label?: string; altLabels?: string[] } | undefined;
      const alt = [...new Set([...(prev?.altLabels ?? []), ...(prev?.label && prev.label !== a.locator.label ? [prev.label] : [])])];
      return { ...a, locator: { ...a.locator, altLabels: alt.length ? alt : undefined } } as Action;
    });
    // Keep the step's buttons (next / save) but re-find them on this page.
    const buttons = step.actions.filter((a) => a.kind === "click" || a.kind === "press").map((a) => {
      if (a.kind !== "click") return a;
      const consequential = isConsequential(a);
      const b = consequential ? plan.submit : plan.next;
      return b ? ({ kind: "click", locator: { label: b.label, role: "button", css: b.css, altLabels: a.locator.label && a.locator.label !== b.label ? [a.locator.label] : undefined }, consequential } as Action) : a;
    });
    const verifies = fills.flatMap((a) => (a.kind === "fill" ? [{ kind: "verify", condition: { kind: "field_has_value", locator: a.locator, value: a.value } } as Action] : []));
    return { ...step, actions: [...fills, ...verifies, ...buttons] };
  }

  /** Run steps; if a dialog interrupts, dismiss it (informational only) and resume the same step. */
  private async runSteps(ctx: ExecContext, steps: WorkflowStep[], start: number, look: () => Promise<PageObservation>): Promise<StepRun> {
    let run = await executeSteps(ctx, steps, start);
    for (let tries = 0; !run.ok && run.error === "state_changed" && tries < 2; tries++) {
      if (!(await this.clearInterruption(ctx, look))) break;
      const prev = run;
      run = await executeSteps(ctx, steps, run.stepIndex);
      run = { ...run, actions: run.actions + prev.actions, results: [...prev.results, ...run.results], resolved: [...prev.resolved, ...run.resolved], read: { ...prev.read, ...run.read } };
    }
    return run;
  }

  private async clearInterruption(ctx: ExecContext, look: () => Promise<PageObservation>): Promise<boolean> {
    const obs = await look();
    if (!obs.dialogs.length) return false;
    const btn = obs.elements.find((e) => e.role === "button" && /^(close|dismiss|ok|okay|got it|no thanks|not now|x|×)$/.test(normLabel(e.label) || e.label.trim().toLowerCase()));
    if (!btn) return false;
    const r = (await ctx.driver.exec({ op: "run", actions: [{ kind: "click", locator: { ref: btn.ref, label: btn.label, role: "button" } }] })) as { results?: Array<{ ok: boolean }> };
    if (!r?.results?.[0]?.ok) return false;
    await settleApp(ctx);
    ctx.emit({ type: "ObservationChanged", change: "dialog_closed" });
    return true;
  }

  /**
   * Discover-and-execute, page by page: map fields locally, escalate to the
   * model only for fields left over (if allowed), act, move to the next page.
   */
  private async discover(
    req: NavigationRequest,
    ctx: ExecContext,
    first: PageObservation,
    look: () => Promise<PageObservation>,
    m: { llmCalls: number; tokens: number; simulated: boolean; actions: number; dup: number },
    allowModel: boolean,
    path: StrategyId[],
  ): Promise<{ ok: boolean; steps: WorkflowStep[]; placed: string[]; fingerprint: string; message: string; error?: string }> {
    const business = BUSINESS_WORKFLOWS[req.objective];
    let remaining = fillableConcepts(req.inputs);
    const placed: string[] = [];
    const steps: WorkflowStep[] = [];
    let obs = first;
    const maxRounds = (this.opts.maxPages ?? 6) * 2;
    let conditional = false;
    let blocked = false;
    let saved = false;
    const result = (ok: boolean, message: string, error?: string) => ({ ok, steps, placed: [...new Set(placed)], fingerprint: first.fingerprint, message, error });
    const exec = async (step: WorkflowStep) => {
      const run = await this.runSteps(ctx, [step], 0, look);
      m.actions += run.actions;
      m.dup += run.duplicatesPrevented;
      return run;
    };

    for (let round = 0; round < maxRounds; round++) {
      ctx.emit({ type: "StateChanged", state: "planning" });
      const plan = planPage(obs, ctx.inputs, { remaining });
      let actions = plan.step.actions;
      let llm = 0;
      if (plan.unmapped.length && allowModel && this.opts.resolver && this.unclaimed(obs, plan.mapped.map((x) => x.ref)).length) {
        // Mid-execution transition: structured → adaptive, for this page's leftovers only.
        if (!path.includes("adaptive_ai")) path.push("adaptive_ai");
        const res = await ctx.clock.time("plan", () => this.opts.resolver!.resolve({ objective: req.objective, inputNames: plan.unmapped, observation: obs }));
        llm = res.llmCalls;
        m.llmCalls += res.llmCalls;
        m.tokens += res.tokens;
        m.simulated ||= res.simulated;
        actions = [...actions, ...stepFromAssignments(obs, res.assignments)];
      }
      if (ctx.token.cancelled) return result(false, "", "cancelled");
      ctx.emit({ type: "PlanGenerated", by: llm ? "model" : "structured", steps: actions.length, llmCalls: llm });
      const filled = actions.flatMap((a) => ("value" in a && "input" in a.value ? [a.value.input] : []));
      placed.push(...filled);
      remaining = remaining.filter((c) => !filled.includes(c));
      if (filled.includes("full_name")) remaining = remaining.filter((c) => c !== "first_name" && c !== "last_name");
      if (filled.includes("first_name") && filled.includes("last_name")) remaining = remaining.filter((c) => c !== "full_name");

      // 1) Fill this page (one batch), verifying each value landed.
      if (actions.length) {
        const verifies = actions.flatMap((a) => (a.kind === "fill" ? [{ kind: "verify", condition: { kind: "field_has_value", locator: a.locator, value: a.value } } as Action] : []));
        const step: WorkflowStep = { actions: [...actions, ...verifies], checkpoint: `round${round + 1}` };
        // Fields that appeared after a choice (Auto → vehicle fields) replay only when present.
        const lead = actions[0];
        if (conditional && (lead.kind === "fill" || lead.kind === "select")) step.when = { kind: "element_present", locator: lead.locator };
        ctx.emit({ type: "StateChanged", state: "executing" });
        const run = await exec(step);
        if (!run.ok) return result(false, `Stopped at ${run.error}.`, run.error);
        steps.push(step);
        if (remaining.length) {
          // Inputs left over: look again (a choice may have revealed fields) before moving on.
          const next = await look();
          if (diffObservations(obs, next).includes("fields_added")) {
            ctx.emit({ type: "ObservationChanged", change: "fields_added" });
            obs = next;
            conditional = true;
            continue;
          }
          obs = next;
        }
      }
      conditional = false;

      // 2) Empty fields nobody claimed, while inputs are left over: there is a field we can't read.
      const mappedRefs = new Set([...plan.mapped.map((x) => x.ref), ...actions.flatMap((a) => ("locator" in a && a.locator?.ref ? [a.locator.ref] : []))]);
      blocked = remaining.length > 0 && this.unclaimed(obs, [...mappedRefs], actions).length > 0;
      if (blocked) break;

      // 3) Move on: next page, or save (consequential), or stop.
      if (plan.next && (remaining.length || business.submits)) {
        const step: WorkflowStep = { actions: [{ kind: "click", locator: { label: plan.next.label, role: "button", css: plan.next.css } }], checkpoint: `next${round + 1}` };
        const run = await exec(step);
        if (!run.ok) return result(false, `Stopped at ${run.error}.`, run.error);
        steps.push(step);
        const next = await look();
        const change = diffObservations(obs, next);
        if (change.length) ctx.emit({ type: "ObservationChanged", change: change[0] });
        obs = next;
        continue;
      }
      if (business.submits && plan.submit) {
        const step: WorkflowStep = { actions: [{ kind: "click", locator: { label: plan.submit.label, role: "button", css: plan.submit.css }, consequential: true }], checkpoint: "save" };
        const run = await exec(step);
        if (!run.ok) return result(false, run.error === "denied" ? "Not approved." : `Stopped at ${run.error}.`, run.error);
        steps.push(step);
        saved = true;
      }
      break;
    }

    const requiredMissing = BUSINESS_WORKFLOWS[req.objective].requires.filter((g) => g.length && !g.some((k) => placed.includes(k)));
    if (blocked || requiredMissing.length) {
      // Never save a partial record: the fields we couldn't read may be the ones that matter.
      return result(false, `Could not find a field for: ${remaining.join(", ")}.`, "unmapped");
    }
    if (business.submits && !saved) return result(false, "Filled the form but found no Save button.", "no_submit");
    const notAsked = remaining.length ? ` This form doesn't ask for: ${remaining.join(", ")}.` : "";
    return result(true, (business.submits ? "Filled and saved." : "Filled. Review and save when ready.") + notAsked);
  }

  /** Empty, enabled, non-sensitive text fields on the page that no action targets. */
  private unclaimed(obs: PageObservation, refs: string[], actions: Action[] = []): string[] {
    const labels = new Set(actions.flatMap((a) => ("locator" in a && a.locator?.label ? [a.locator.label] : [])));
    return obs.elements
      .filter((e) => /textbox|combobox/.test(e.role) && e.enabled && !e.sensitive && !(e.value ?? "").trim() && !refs.includes(e.ref) && !labels.has(e.label))
      .map((e) => e.label);
  }

}
