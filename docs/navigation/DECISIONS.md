# Navigation engine: architecture decisions

## ADR-001 Build inside the Electron main process, in TypeScript

- **Context.** The brief leaves Go vs Node, storage and service boundaries to the repository assessment. Amor's browser surfaces (`WebContentsView`) live in the Electron main process; the Voicee Go backend owns telephony and has no access to them.
- **Decision.** The engine is a TypeScript library (`src/navigation/`) hosted by the main process (`electron/navigationService.ts`). Its page half is injected as source text.
- **Consequences.** Zero network hops between decision and action; testable in Node with Playwright; no new service to deploy. A Go port is not needed unless navigation moves server-side, which the security model argues against (credentials stay on the broker's Mac).

## ADR-002 Structure first, declarative actions only

- **Decision.** Observe through the DOM/accessibility structure; act through a closed set of typed actions resolved by locators. No screenshots on the fast path, no coordinates, no model-written code.
- **Why.** The apps brokers use are DOM pages; structure is faster and verifiable (`field_has_value`, `no_errors`). It also satisfies "never execute arbitrary model-generated JavaScript".
- **Trade-off.** Canvas-only or remote-desktop apps need the realtime visual strategy (ADR-004).

## ADR-003 Workflow registry as versioned JSON, per scope, input references only

- **Decision.** One registry file per Amor installation (`userData/amor-nav-workflows.json`), entries scoped to organization (and optionally user); plans store `{input: "first_name"}`, never values; `remember()` refuses plans whose literals contain this request's values.
- **Why.** Local-first matches the product (broker's own Mac, own CRM sign-in); no customer data leaves the machine through learned knowledge. A shared org registry is a later sync step, not a storage change.
- **Lifecycle.** candidate → validated (2) → active (5); degraded/superseded/disabled; repairs are new versions with `parentId`, old ones kept for rollback.

## ADR-004 Realtime visual behind a provider port; Gemini Live deferred

- **Decision.** `RealtimeVisualProvider` is provider-independent and may only *describe* a target; the deterministic executor still acts. `GeminiLiveProvider` reports itself unavailable until `AMOR_NAV_REALTIME=1`, a key, and the streaming client exist.
- **Why.** On the forms in scope, structure finished in ~0.3–0.5 s; a video loop adds frame upload and model turn latency for no gain. Gemini Live (official API only) stays the first candidate for visual-only surfaces; evaluation criteria in ROLLOUT.md phase 3.

## ADR-005 The model maps fields; it does not plan actions

- **Decision.** Adaptive AI = one call per page asking "which element ref is which input?", with labels and input *names* only. Output is JSON, validated against the live page (existing ref, fillable role, not sensitive, input requested, one-to-one).
- **Why.** Smallest possible model surface: no values leave the app, no prompt-injected page text can create actions, and the answer becomes a replayable plan.

## ADR-006 One request per surface; newest wins; idempotent consequential actions

- **Decision.** Each browser surface runs one request at a time; a new request cancels the old one's token before its next round trip. A request id seen twice returns the same handle. Consequential actions carry an idempotency key per request/step/action.
- **Why.** Live calls change course mid-sentence; stale actions must never land (Opensky: never let a late response trigger input).

## ADR-007 CRM caller lookup is the first learned workflow

- **Decision.** Keep the proven lookup runner, plug it in as the `find_customer` objective handler, and store its recipe in the registry (`src/crm/recipeWorkflow.ts`).
- **Why.** Gives the registry, telemetry and scope model a real, daily workload without regressing Goal 1 speed (replay ~0.7 s on the test CRM, 0 model calls).

## ADR-008 Ship behind flags, measure before switching

- **Decision.** `AMOR_NAV_ENGINE` (engine + CRM via engine), `AMOR_NAV_REALTIME` (visual provider). Default off. Benchmarks label simulated model latency and keep failed runs.
