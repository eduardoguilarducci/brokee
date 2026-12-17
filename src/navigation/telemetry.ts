/**
 * Navigation telemetry: per-stage latency (P50/P95) and the three KPIs.
 *
 *  - workflow reuse rate: share of completed requests served by replaying a
 *    stored workflow;
 *  - navigation inference density: model calls per completed request
 *    (target: zero for known workflows);
 *  - workflow repair rate: share of replays that needed a repair.
 *
 * Kept in memory with a bounded window; no customer values are recorded.
 */
import type { NavigationOutcome, StrategyId } from "./types";

export function percentile(values: number[], p: number): number | null {
  if (!values.length) return null;
  const s = [...values].sort((a, b) => a - b);
  const idx = Math.min(s.length - 1, Math.max(0, Math.ceil((p / 100) * s.length) - 1));
  return s[idx];
}

export type TelemetryRecord = {
  at: number;
  objective: string;
  appId: string;
  ok: boolean;
  strategy: StrategyId | null;
  path: StrategyId[];
  workflowReused: boolean;
  repaired: boolean;
  totalMs: number;
  stages: Record<string, number>;
  llmCalls: number;
  tokens: number;
  actions: number;
  observations: number;
  duplicatesPrevented: number;
  humanInterventions: number;
  /** Model latency in this run was simulated (benchmarks). */
  simulated: boolean;
};

export class NavigationTelemetry {
  private records: TelemetryRecord[] = [];
  constructor(private readonly limit = 500) {}

  record(outcome: NavigationOutcome, meta: { objective: string; appId: string; simulated?: boolean }): TelemetryRecord {
    const r: TelemetryRecord = {
      at: Date.now(),
      objective: meta.objective,
      appId: meta.appId,
      ok: outcome.ok,
      strategy: outcome.strategy,
      path: outcome.path,
      workflowReused: outcome.workflowReused,
      repaired: outcome.repaired,
      totalMs: outcome.metrics.totalMs,
      stages: outcome.metrics.stages,
      llmCalls: outcome.metrics.llmCalls,
      tokens: outcome.metrics.tokens,
      actions: outcome.metrics.actions,
      observations: outcome.metrics.observations,
      duplicatesPrevented: outcome.metrics.duplicateActionsPrevented,
      humanInterventions: outcome.metrics.humanInterventions,
      simulated: Boolean(meta.simulated),
    };
    this.records.push(r);
    if (this.records.length > this.limit) this.records.splice(0, this.records.length - this.limit);
    return r;
  }

  all(): TelemetryRecord[] {
    return [...this.records];
  }

  summary(filter?: (r: TelemetryRecord) => boolean) {
    const rs = filter ? this.records.filter(filter) : this.records;
    const done = rs.filter((r) => r.ok);
    const replays = rs.filter((r) => r.path.includes("known_workflow"));
    const stageNames = [...new Set(rs.flatMap((r) => Object.keys(r.stages)))];
    const stages: Record<string, { p50: number | null; p95: number | null }> = {};
    for (const s of stageNames) {
      const v = rs.map((r) => r.stages[s]).filter((x): x is number => typeof x === "number");
      stages[s] = { p50: percentile(v, 50), p95: percentile(v, 95) };
    }
    const byStrategy: Record<string, number> = {};
    for (const r of rs) byStrategy[r.strategy ?? "none"] = (byStrategy[r.strategy ?? "none"] ?? 0) + 1;
    return {
      requests: rs.length,
      successRate: rs.length ? done.length / rs.length : null,
      totalMs: { p50: percentile(rs.map((r) => r.totalMs), 50), p95: percentile(rs.map((r) => r.totalMs), 95) },
      stages,
      byStrategy,
      kpis: {
        workflowReuseRate: done.length ? done.filter((r) => r.workflowReused).length / done.length : null,
        llmCallsPerCompletedRequest: done.length ? done.reduce((a, r) => a + r.llmCalls, 0) / done.length : null,
        workflowRepairRate: replays.length ? replays.filter((r) => r.repaired).length / replays.length : null,
      },
      simulatedRuns: rs.filter((r) => r.simulated).length,
    };
  }
}
