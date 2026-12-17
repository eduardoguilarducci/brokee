/**
 * Intelligent router: picks the fastest reliable strategy for a request and
 * says why. The engine walks the returned order and may move to the next
 * strategy (or escalate mid-page) when one fails; every transition is logged.
 *
 * Order of preference: authorized API > known workflow > structured >
 * adaptive AI > realtime visual > human.
 */
import type { NavigationWorkflow, PageObservation, StrategyChoice, StrategyId, NavigationRequest } from "./types";

export type RouteInput = {
  request: NavigationRequest;
  workflow: NavigationWorkflow | null;
  /** Concepts the saved workflow does not cover for this request. */
  workflowGaps: string[];
  observation: PageObservation | null;
  apiAvailable: boolean;
  resolverAvailable: boolean;
  resolverSimulated: boolean;
  realtime: { ok: boolean; reason: string };
  humanAvailable: boolean;
};

export type Route = StrategyChoice & { order: StrategyId[] };

export function route(input: RouteInput): Route {
  const reasons: string[] = [];
  const skipped: Route["skipped"] = [];
  const order: StrategyId[] = [];
  const { request: req } = input;

  if (req.forceStrategy) {
    return { strategy: req.forceStrategy, order: [req.forceStrategy], reasons: [`Forced by caller: ${req.forceStrategy}.`], skipped };
  }

  if (input.observation?.signedOut) {
    reasons.push("The application asks for a sign-in. Amor never types credentials: handing over to the broker.");
    order.push("human");
    return { strategy: "human", order, reasons, skipped };
  }

  if (input.apiAvailable) {
    order.push("api");
    reasons.push("An authorized API/MCP connector covers this objective.");
  } else skipped.push({ strategy: "api", reason: "No API or MCP connector configured for this application." });

  if (input.workflow && input.workflowGaps.length === 0) {
    order.push("known_workflow");
    reasons.push(
      `Saved workflow v${input.workflow.version} (${input.workflow.state}, ${input.workflow.stats.successes}/${input.workflow.stats.runs} ok) replays with no model calls.`,
    );
  } else if (input.workflow) {
    skipped.push({ strategy: "known_workflow", reason: `Saved workflow does not cover: ${input.workflowGaps.join(", ")}.` });
  } else skipped.push({ strategy: "known_workflow", reason: "No saved workflow for this objective on this application yet." });

  order.push("structured");
  if (!order.includes("known_workflow")) reasons.push("Page structure (labels, roles, forms) is readable: map fields locally, no model.");

  if (input.resolverAvailable) {
    order.push("adaptive_ai");
    reasons.push(`Model fallback for fields the local map can't place${input.resolverSimulated ? " (simulated model)" : ""}.`);
  } else skipped.push({ strategy: "adaptive_ai", reason: "No model configured for navigation." });

  if (input.realtime.ok) order.push("realtime_visual");
  else skipped.push({ strategy: "realtime_visual", reason: input.realtime.reason });

  if (input.humanAvailable) order.push("human");
  else skipped.push({ strategy: "human", reason: "Running in the background: no one to hand over to." });

  return { strategy: order[0], order, reasons, skipped };
}
