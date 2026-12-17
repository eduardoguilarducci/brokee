/**
 * Amor Navigation Engine: shared types.
 *
 * "Discover dynamically. Execute deterministically. Learn continuously.
 *  Reason selectively. Observe in real time."
 *
 * Everything here is plain data so it crosses IPC, lands in the workflow
 * registry file, and is testable without Electron.
 */

// ——— Requests ———

export type NavigationSource = "text" | "voice" | "navigator" | "agent" | "workflow" | "background" | "call";

/** Business objectives Amor knows how to verify. New ones plug in via BusinessWorkflow. */
export type ObjectiveId = "find_customer" | "fill_form" | "create_customer" | "update_contact" | "read_record";

export type NavigationRequest = {
  /** Navigation session id (one per request; retries keep it). */
  id: string;
  source: NavigationSource;
  objective: ObjectiveId;
  /** Canonical business inputs, by concept id (first_name, phone, …). Never persisted in workflows. */
  inputs: Record<string, string>;
  /** Where to do it. The router can fill this from the CRM setting. */
  target: { url: string; appId?: string | null };
  /** User + organization scope: workflows and browser profiles never cross it. */
  scope: { orgId: string; userId: string };
  /** Hard latency budget for the whole request. */
  deadlineMs?: number;
  /** Strategy the caller insists on (tests, troubleshooting). */
  forceStrategy?: StrategyId;
  /** Allow consequential actions (submit/save/send) without asking. Default false. */
  preApproved?: boolean;
};

// ——— Strategies ———

export type StrategyId =
  | "api" // direct authorized API / MCP integration
  | "known_workflow" // deterministic replay of a validated workflow
  | "structured" // DOM / accessibility, semantic mapping, batched actions, no model
  | "adaptive_ai" // model reads the compact page model and writes a declarative plan
  | "realtime_visual" // streamed frames to a realtime multimodal model
  | "human"; // takeover, sign-in, approvals, corrections

export type StrategyChoice = {
  strategy: StrategyId;
  /** Why it was picked (or skipped): shown in troubleshooting, kept in telemetry. */
  reasons: string[];
  skipped: Array<{ strategy: StrategyId; reason: string }>;
};

// ——— Observation ———

export type ElementInfo = {
  ref: string;
  role: string;
  tag: string;
  type?: string;
  label: string;
  name?: string;
  placeholder?: string;
  required?: boolean;
  enabled: boolean;
  checked?: boolean;
  /** Current value, unless the field is sensitive. */
  value?: string;
  sensitive?: boolean;
  options?: string[];
  /** Short stable-ish CSS hint (id / name / aria-label based). */
  css?: string;
};

export type PageObservation = {
  id: string;
  at: number;
  sessionId: string;
  url: string;
  title: string;
  /** Changes whenever the meaningful state changes (elements, dialogs, errors, url). */
  stateVersion: string;
  /** Identifies the *kind* of page (route shape + field labels), stable across records. */
  fingerprint: string;
  source: "dom";
  headings: string[];
  elements: ElementInfo[];
  dialogs: string[];
  errors: string[];
  signedOut: boolean;
  /** Observation cost: build time in the page. */
  ms: number;
};

export type ChangeKind =
  | "navigation"
  | "dialog_opened"
  | "dialog_closed"
  | "validation_error"
  | "fields_added"
  | "fields_removed"
  | "enabled_changed"
  | "none";

// ——— Actions (constrained, declarative: no model-written code ever runs) ———

/** How to find an element again, in order of trust. Never screen coordinates. */
export type Locator = {
  ref?: string;
  concept?: string;
  role?: string;
  label?: string;
  /** Other labels this element has had (self-healing keeps them). */
  altLabels?: string[];
  name?: string;
  placeholder?: string;
  text?: string;
  css?: string;
};

export type Action =
  | { kind: "navigate"; url: string }
  | { kind: "fill"; locator: Locator; value: ValueRef }
  | { kind: "select"; locator: Locator; value: ValueRef }
  | { kind: "check"; locator: Locator; checked: boolean }
  | { kind: "click"; locator: Locator; consequential?: boolean }
  | { kind: "press"; locator: Locator; key: "Enter" | "Tab" | "Escape" }
  | { kind: "wait_for"; condition: Condition; timeoutMs?: number }
  | { kind: "verify"; condition: Condition }
  | { kind: "read"; into: string; locator?: Locator }
  | { kind: "request_human"; reason: string };

/**
 * A value is a reference to a business input ({input: "first_name"}) or a fixed
 * literal that is part of the interface (e.g. a dropdown's "Auto"). Workflows
 * store references only; the executor binds them to this request's inputs.
 */
export type ValueRef = { input: string } | { literal: string };

export type Condition =
  | { kind: "url_matches"; pattern: string }
  | { kind: "element_present"; locator: Locator }
  | { kind: "element_absent"; locator: Locator }
  | { kind: "text_present"; text: string }
  | { kind: "no_errors" }
  | { kind: "field_has_value"; locator: Locator; value: ValueRef };

export type ActionResult = {
  index: number;
  kind: Action["kind"];
  ok: boolean;
  ms: number;
  error?: "not_found" | "ambiguous" | "disabled" | "timeout" | "condition_failed" | "state_changed" | "cancelled" | "denied" | "stale" | string;
  /** Locator that actually matched (for self-healing). */
  resolved?: { label: string; role: string; css?: string };
  read?: Record<string, string>;
  change?: ChangeKind;
};

export type ActionBatch = {
  id: string;
  actions: Action[];
  /** Stop and re-evaluate if the page changed meaningfully since this version. */
  expectStateVersion?: string;
};

// ——— Workflows ———

export type WorkflowState = "discovered" | "candidate" | "validated" | "active" | "degraded" | "superseded" | "disabled";

export type WorkflowStep = {
  actions: Action[];
  /** Checkpoint: replay can resume here after a repair. */
  checkpoint?: string;
  /** Only run when the condition holds (dynamic forms). */
  when?: Condition;
  /** Must hold after the step (validates the transition). */
  expect?: Condition[];
};

export type NavigationWorkflow = {
  id: string;
  objective: ObjectiveId;
  /** App identity: origin + optional path prefix. */
  appId: string;
  /** Page fingerprints this plan was recorded against. */
  fingerprints: string[];
  scope: { orgId: string; userId: string | null };
  version: number;
  state: WorkflowState;
  inputs: string[];
  steps: WorkflowStep[];
  success: Condition[];
  provenance: "discovered_structured" | "discovered_ai" | "demonstrated" | "configured" | "repaired" | "imported";
  parentId: string | null;
  stats: {
    runs: number;
    successes: number;
    failures: number;
    repairs: number;
    lastSuccessAt: string | null;
    p50Ms: number | null;
    recentMs: number[];
  };
  createdAt: string;
  updatedAt: string;
};

// ——— Lifecycle ———

export type NavigationState =
  | "idle"
  | "understanding_intent"
  | "resolving_application"
  | "checking_known_workflows"
  | "observing"
  | "discovering"
  | "planning"
  | "executing"
  | "validating"
  | "recovering"
  | "awaiting_approval"
  | "human_controlled"
  | "interrupted"
  | "completed"
  | "failed"
  | "cancelled";

export type NavigationEvent =
  | { type: "NavigationRequested"; request: NavigationRequest }
  | { type: "StateChanged"; state: NavigationState }
  | { type: "StrategySelected"; choice: StrategyChoice }
  | { type: "ObservationReceived"; observationId: string; stateVersion: string; fingerprint: string; elements: number; ms: number }
  | { type: "ObservationChanged"; change: ChangeKind }
  | { type: "WorkflowMatched"; workflowId: string; version: number; state: WorkflowState }
  | { type: "WorkflowDiscovered"; workflowId: string }
  | { type: "PlanGenerated"; by: "structured" | "model"; steps: number; llmCalls: number }
  | { type: "ActionBatchDispatched"; batchId: string; actions: number }
  | { type: "ActionCompleted"; batchId: string; result: ActionResult }
  | { type: "ActionFailed"; batchId: string; result: ActionResult }
  | { type: "ValidationCompleted"; ok: boolean; failed: string[] }
  | { type: "WorkflowRepairRequested"; workflowId: string; stepIndex: number; reason: string }
  | { type: "WorkflowValidated"; workflowId: string; state: WorkflowState }
  | { type: "HumanInterventionRequested"; reason: string; approvalId?: string; summary?: string }
  | { type: "NavigationInterrupted"; reason: string }
  | { type: "NavigationCompleted"; outcome: NavigationOutcome };

export type NavigationOutcome = {
  requestId: string;
  ok: boolean;
  state: "completed" | "failed" | "cancelled";
  strategy: StrategyId | null;
  /** Every strategy used, in order (transitions show recovery). */
  path: StrategyId[];
  workflowId: string | null;
  workflowReused: boolean;
  repaired: boolean;
  output: Record<string, string>;
  message: string;
  metrics: NavigationMetrics;
};

export type NavigationMetrics = {
  totalMs: number;
  /** Agent-controlled time vs time the application took (loads, network). */
  stages: Record<string, number>;
  llmCalls: number;
  tokens: number;
  observations: number;
  actions: number;
  duplicateActionsPrevented: number;
  humanInterventions: number;
};
