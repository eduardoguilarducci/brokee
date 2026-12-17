/**
 * Workflow Registry: versioned, scoped navigation plans that replay without a model.
 *
 * Discover → Execute → Validate → Remember → Reuse → Repair.
 *
 * - Plans store input *references* ({input: "first_name"}), never values. A plan
 *   that contains a literal equal to one of the inputs it was recorded with is
 *   rejected (no customer data in reusable knowledge).
 * - Lifecycle: discovered → candidate → validated → active; degraded on
 *   failures; a repair creates a new candidate version and supersedes the old
 *   one only after it validates. The previous version is kept for rollback.
 * - Scope: a workflow belongs to one organization (and optionally one user) and
 *   is never matched for another.
 */
import type {
  Action,
  Condition,
  NavigationWorkflow,
  ObjectiveId,
  WorkflowState,
  WorkflowStep,
} from "./types";

export interface RegistryStore {
  load(): NavigationWorkflow[];
  save(all: NavigationWorkflow[]): void;
}

export class MemoryStore implements RegistryStore {
  constructor(private items: NavigationWorkflow[] = []) {}
  load() {
    return JSON.parse(JSON.stringify(this.items)) as NavigationWorkflow[];
  }
  save(all: NavigationWorkflow[]) {
    this.items = JSON.parse(JSON.stringify(all));
  }
}

/** Successful verified runs before a discovered plan is trusted for silent replay. */
export const PROMOTE_AFTER = 2;
/** Consecutive failures that mark an active workflow degraded. */
export const DEGRADE_AFTER = 2;

const REPLAYABLE: WorkflowState[] = ["candidate", "validated", "active"];

export function appIdOf(url: string): string {
  try {
    const u = new URL(url);
    return `${u.origin}`;
  } catch {
    return url;
  }
}

function now(): string {
  return new Date().toISOString();
}

function rid(): string {
  return `wf_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}`;
}

function walkValues(steps: WorkflowStep[], success: Condition[]): string[] {
  const out: string[] = [];
  const fromAction = (a: Action) => {
    if ("value" in a && a.value && "literal" in a.value) out.push(a.value.literal);
  };
  const fromCond = (c: Condition) => {
    if (c.kind === "text_present") out.push(c.text);
    if (c.kind === "field_has_value" && "literal" in c.value) out.push(c.value.literal);
  };
  for (const s of steps) {
    s.actions.forEach(fromAction);
    if (s.when) fromCond(s.when);
    s.expect?.forEach(fromCond);
  }
  success.forEach(fromCond);
  return out;
}

/** True if the plan carries any of this request's business values. */
export function leaksInputs(steps: WorkflowStep[], success: Condition[], inputs: Record<string, string>): string[] {
  const values = Object.values(inputs)
    .map((v) => v.trim().toLowerCase())
    .filter((v) => v.length >= 3);
  const lits = walkValues(steps, success).map((v) => v.trim().toLowerCase());
  return lits.filter((l) => values.some((v) => l.includes(v) || (v.length >= 4 && v.includes(l) && l.length >= 4)));
}

export class WorkflowRegistry {
  private items: NavigationWorkflow[];
  constructor(private readonly store: RegistryStore) {
    this.items = store.load();
  }

  all(): NavigationWorkflow[] {
    return this.items.map((w) => ({ ...w }));
  }

  get(id: string): NavigationWorkflow | undefined {
    return this.items.find((w) => w.id === id);
  }

  private persist() {
    this.store.save(this.items);
  }

  /**
   * Find a replayable workflow for this objective on this app, in this scope.
   * Prefers a matching page fingerprint, then validated/active, then success rate.
   */
  match(input: {
    objective: ObjectiveId;
    appId: string;
    scope: { orgId: string; userId: string };
    fingerprint?: string | null;
  }): NavigationWorkflow | null {
    const pool = this.items.filter(
      (w) =>
        w.objective === input.objective &&
        w.appId === input.appId &&
        w.scope.orgId === input.scope.orgId &&
        (w.scope.userId === null || w.scope.userId === input.scope.userId) &&
        REPLAYABLE.includes(w.state),
    );
    if (!pool.length) return null;
    const rank = (w: NavigationWorkflow) =>
      (input.fingerprint && w.fingerprints.includes(input.fingerprint) ? 1000 : 0) +
      (w.state === "active" ? 300 : w.state === "validated" ? 200 : 0) +
      Math.round((100 * w.stats.successes) / Math.max(1, w.stats.runs)) +
      w.version;
    return [...pool].sort((a, b) => rank(b) - rank(a))[0];
  }

  /** Store a plan that just succeeded and was verified. Starts as a candidate. */
  remember(input: {
    objective: ObjectiveId;
    appId: string;
    fingerprint: string;
    scope: { orgId: string; userId: string | null };
    inputs: string[];
    steps: WorkflowStep[];
    success: Condition[];
    provenance: NavigationWorkflow["provenance"];
    parentId?: string | null;
    boundInputs: Record<string, string>;
    ms: number;
  }): NavigationWorkflow {
    const leaks = leaksInputs(input.steps, input.success, input.boundInputs);
    if (leaks.length) throw new Error(`Refusing to store a workflow that contains customer values (${leaks.length}).`);
    const parent = input.parentId ? this.get(input.parentId) : undefined;
    const wf: NavigationWorkflow = {
      id: rid(),
      objective: input.objective,
      appId: input.appId,
      fingerprints: [input.fingerprint],
      scope: input.scope,
      version: parent ? parent.version + 1 : 1,
      state: "candidate",
      inputs: input.inputs,
      steps: input.steps,
      success: input.success,
      provenance: input.provenance,
      parentId: parent?.id ?? null,
      stats: { runs: 1, successes: 1, failures: 0, repairs: parent ? 1 : 0, lastSuccessAt: now(), p50Ms: input.ms, recentMs: [input.ms] },
      createdAt: now(),
      updatedAt: now(),
    };
    this.items.push(wf);
    this.persist();
    return wf;
  }

  /** Record a replay. Promotes after PROMOTE_AFTER verified successes; degrades after failures. */
  recordRun(id: string, run: { ok: boolean; ms: number; fingerprint?: string | null }): NavigationWorkflow | undefined {
    const w = this.get(id);
    if (!w) return undefined;
    w.stats.runs += 1;
    if (run.ok) {
      w.stats.successes += 1;
      w.stats.lastSuccessAt = now();
      w.stats.recentMs = [...w.stats.recentMs, run.ms].slice(-20);
      const sorted = [...w.stats.recentMs].sort((a, b) => a - b);
      w.stats.p50Ms = sorted[Math.floor(sorted.length / 2)];
      if (run.fingerprint && !w.fingerprints.includes(run.fingerprint)) w.fingerprints = [...w.fingerprints, run.fingerprint].slice(-10);
      if (w.state === "degraded") w.state = "validated";
      if (w.state === "candidate" && w.stats.successes >= PROMOTE_AFTER) {
        w.state = "validated";
        // A validated revision retires the version it repaired.
        if (w.parentId) {
          const parent = this.get(w.parentId);
          if (parent && parent.state !== "disabled") parent.state = "superseded";
        }
      }
      if (w.state === "validated" && w.stats.successes >= PROMOTE_AFTER + 3) w.state = "active";
    } else {
      w.stats.failures += 1;
      const recentFailures = w.stats.runs - w.stats.successes;
      if ((w.state === "active" || w.state === "validated") && recentFailures >= DEGRADE_AFTER) w.state = "degraded";
      if (w.state === "candidate" && w.stats.failures >= DEGRADE_AFTER) w.state = "disabled";
    }
    w.updatedAt = now();
    this.persist();
    return w;
  }

  setState(id: string, state: WorkflowState): void {
    const w = this.get(id);
    if (!w) return;
    w.state = state;
    w.updatedAt = now();
    this.persist();
  }

  /** KPI inputs for the troubleshooting view. */
  summary() {
    const by: Record<string, number> = {};
    for (const w of this.items) by[w.state] = (by[w.state] ?? 0) + 1;
    return { total: this.items.length, byState: by };
  }
}
