# Navigation engine architecture

## 1. Assessment of today's navigation (AS-IS)

What the repository does before this change (December 2026):

| Area | Today | Problem for live calls |
|---|---|---|
| Navigator (hub chat, `src/agent/intentRouting.ts` → OpenBot/Codex runtime) | An LLM loop: `openbot_browser__snapshot` → model → `openbot_browser__act`, one model call per step. Premise budget 15 s (`src/agent/browserAutomationPremise.ts`). | A 15-field form is 15+ model round trips. Latency scales with steps, not with the app. |
| Lessons replay (`electron/lessonRunner.ts`) | Recorded lessons are replayed **through the model** (tool loop, up to 48 steps). | "Learned" work still pays model latency and cost on every run; nothing becomes deterministic. |
| CRM caller lookup (PR #15, `src/crm/*`, `electron/crmNavigator.ts`) | Deterministic, CRM-agnostic, warm dedicated view, per-CRM recipe. ~0.4 s on BayDesk. | The only deterministic path; recipe format is private to the lookup. |
| Desktop control (`electron/desktopControl.ts`) | Native mouse/keyboard for the whole Mac. | Not used for web apps; no structure, no verification. |
| Telemetry | Console timing in the CRM lookup only. | No per-stage latency, no reuse or repair KPIs. |
| Language / runtime | Electron main (TypeScript) + React renderer; Voicee backend is a separate Go service. | Navigation must run next to the browser surface, i.e. in the Electron main process. |

```mermaid
flowchart LR
  subgraph AS-IS
    U[Broker / call] --> H[Hub intent routing]
    H -->|navigation| OB[OpenBot runtime]
    OB --> M1[(LLM)]
    M1 --> OB
    OB -->|snapshot / act, 1 step| BR[Agent browser]
    H -->|lesson| LR[Lesson runner]
    LR --> M2[(LLM)]
    M2 --> LR
    LR --> BR
    C[Call connects] --> CL[CRM lookup runner] --> CV[CRM view]
  end
```

## 2. The engine (TO-BE)

```mermaid
flowchart TB
  subgraph Sources
    T[Text / voice / Navigator UI] 
    CALL[Call events]
    AG[Agents / workflows / background]
  end
  Sources --> GW[Navigation gateway\nNavigationEngine.request]
  GW --> SM[State machine + events]
  GW --> RT[Router\nreasons + skips]
  RT -->|1| API[API / MCP connector]
  RT -->|2| KW[Known workflow\nregistry replay]
  RT -->|3| ST[Structured\nsemantic field map]
  RT -->|4| AI[Adaptive AI\nmodel maps leftover fields]
  RT -->|5| RV[Realtime visual\nGemini Live port, off]
  RT -->|6| HU[Human\ntakeover / sign-in / approval]
  KW --> EX[Deterministic executor]
  ST --> EX
  AI --> EX
  EX --> PR[Page runtime\nin the app's page]
  PR --> OBS[Observation engine\ncompact model + change hash]
  OBS --> RT
  EX --> REG[(Workflow registry\nversioned, scoped)]
  GW --> TEL[(Telemetry\nP50/P95, KPIs)]
```

Principles in code:

- **Models never act.** A model (when configured) answers one constrained question per page: which element is which input. Its answer is validated against the live page (`validateAssignments`); the executor builds the actions. No model-written JavaScript, selectors-as-code, URLs or shell ever run.
- **Structure first.** Labels, roles, form semantics and input types place most fields locally (`semantic.ts`). The model is the fallback for leftovers, per page, mid-execution.
- **Batches, not steps.** All fills on a page go in one in-page call; a click or Enter ends the batch; the executor waits for the app's own state change, not a timer.
- **Learned work is deterministic.** A verified run is remembered as a declarative plan with input references; replays use zero model calls.
- **Fresh state only.** Batches carry the page state they were planned on; a dialog or a newer request stops the batch.

### 2.1 Request lifecycle

```mermaid
stateDiagram-v2
  [*] --> understanding_intent
  understanding_intent --> resolving_application
  understanding_intent --> failed: missing inputs
  resolving_application --> observing
  observing --> checking_known_workflows
  checking_known_workflows --> executing: known workflow
  checking_known_workflows --> discovering: no workflow
  checking_known_workflows --> human_controlled: sign-in page
  discovering --> planning
  planning --> executing
  executing --> planning: next page / revealed fields
  executing --> awaiting_approval: consequential action
  awaiting_approval --> executing: approved
  awaiting_approval --> failed: denied / timeout
  executing --> recovering: replay step failed
  recovering --> executing: step repaired
  recovering --> discovering: repair failed
  executing --> validating
  validating --> completed
  validating --> failed: app reported errors
  human_controlled --> completed: broker done
  human_controlled --> failed: no takeover
  executing --> cancelled: cancel / superseded
  completed --> [*]
  failed --> [*]
  cancelled --> [*]
```

Domain events (`NavigationEvent` in `types.ts`): NavigationRequested (input values masked), StateChanged, StrategySelected, ObservationReceived, ObservationChanged, WorkflowMatched, WorkflowDiscovered, PlanGenerated, ActionBatchDispatched, ActionCompleted, ActionFailed, ValidationCompleted, WorkflowRepairRequested, HumanInterventionRequested, NavigationInterrupted, NavigationCompleted.

### 2.2 Sequences

First visit (structured, model only for leftovers):

```mermaid
sequenceDiagram
  participant C as Caller (UI / call / agent)
  participant E as Engine
  participant R as Registry
  participant P as Page runtime
  participant M as Model (optional)
  C->>E: request(objective, inputs, target, scope)
  E->>P: load target, settle, observe
  P-->>E: observation (elements, stateVersion, fingerprint)
  E->>R: match(objective, app, scope)
  R-->>E: none
  E->>E: planPage: semantic map
  opt fields left and empty fields unclaimed
    E->>M: labels + input names (no values)
    M-->>E: assignments (validated)
  end
  E->>P: run batch: fills + verifies
  E->>P: click Next / Save (approval if consequential)
  P-->>E: yielded; wait for state change
  E->>P: verify no_errors
  E->>R: remember(plan with input refs) → candidate v1
  E-->>C: outcome + metrics
```

Replay with self-healing:

```mermaid
sequenceDiagram
  participant E as Engine
  participant R as Registry
  participant P as Page runtime
  participant M as Model (optional)
  E->>R: match → v1 (validated)
  E->>P: run step 1 batch
  P-->>E: not_found at step 1 action 4
  E->>P: observe
  E->>E: re-plan step 1 locally
  opt still unmapped
    E->>M: leftover inputs only
  end
  E->>P: run repaired step 1, then steps 2..n
  E->>R: recordRun(v1, failed); remember v2 (parent v1, old labels kept as alternates)
  Note over R: v2 becomes validated after 2 successes and supersedes v1
```

Interruption:

```mermaid
sequenceDiagram
  participant A as Request A
  participant B as Request B
  participant E as Engine
  participant P as Page
  A->>E: request on CRM view
  E->>P: batch (A)
  B->>E: request on the same view
  E->>E: cancel A's token (superseded)
  P-->>E: A's batch result
  E->>E: A cancelled: result dropped, no further actions
  E->>P: B's batches
```

## 3. Schemas

All types live in `src/navigation/types.ts`.

- **NavigationRequest**: `id, source, objective, inputs (by concept), target {url, appId}, scope {orgId, userId}, deadlineMs, forceStrategy, preApproved`.
- **PageObservation**: `id, at, sessionId, url, title, stateVersion, fingerprint, source, headings, elements[], dialogs, errors, signedOut, ms`. Elements carry `ref, role, tag, type, label, name, placeholder, required, enabled, checked, value (never for sensitive fields), sensitive, options, css`.
  - `stateVersion` hashes url + interactive element roles/labels/enabled/required + dialogs + errors: animations, timers and ads do not change it (insignificant), new fields/dialogs/errors/navigation do (meaningful, classified by `diffObservations`).
  - `fingerprint` hashes host + route shape + input labels: the *kind* of page, stable across records.
- **Action** (closed union): navigate, fill, select, check, click (consequential flag), press, wait_for, verify, read, request_human. Values are `ValueRef` = `{input}` or `{literal}`.
- **Locator**: `concept, role, label, altLabels, name, placeholder, text, css` (no coordinates; refs only within one page load).
- **NavigationWorkflow**: `id, objective, appId, fingerprints, scope, version, state, inputs, steps[{actions, checkpoint, when, expect}], success, provenance, parentId, stats{runs, successes, failures, repairs, p50Ms, recentMs}`.
- **Lifecycle**: discovered → candidate → validated (2 verified successes) → active (5) ; degraded (2 failures) ; superseded (a validated repair replaced it) ; disabled (a candidate that failed twice).
- **NavigationOutcome / NavigationMetrics**: path of strategies, reuse/repair flags, `stages` (observe, plan, execute, app_wait, validate, approval), model calls, tokens, actions, duplicates prevented, human interventions.

## 4. Business workflows vs navigation plans

`business.ts` says *what* (find the customer, create a customer, update contact, fill a form, read a record): required inputs, whether it writes, whether it ends in a consequential action. The registry holds *how*, per application and scope. The same business workflow gets a different plan on each CRM, and a plan never holds the customer's data.

## 5. Integration

- `electron/navigationService.ts` creates the engine when `AMOR_NAV_ENGINE=1`, with a file-backed registry (`userData/amor-nav-workflows.json`), the Lessons model config read per request (so a key added later in Settings is used), and the Gemini Live port (unavailable).
- `electron/crmNavigator.ts`: the CRM view is the first surface. `find_customer` runs the existing lookup runner as an objective handler, so the lookup's per-CRM recipe becomes a registry workflow (`src/crm/recipeWorkflow.ts`). The panel shows how it ran ("saved workflow · no model").
- IPC: `nav:start` (fill_form, create_customer, update_contact, read_record on the CRM view; never pre-approved), `nav:cancel`, `nav:approve`, `nav:resume`, `nav:summary`; events on `nav:event`.
- The OpenBot Navigator and Lessons are unchanged in this step. Routing them through the gateway is rollout phase 2 (see ROLLOUT.md).
