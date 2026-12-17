# Amor navigation engine

**Discover dynamically. Execute deterministically. Learn continuously. Reason selectively. Observe in real time.**

The engine is how Amor works inside a broker's web apps (CRM, AMS, carrier portals) during and after a call. It evolves Amor's existing navigation instead of adding a second agent: the Electron app keeps one browser surface per app (today the CRM view), and every navigation request goes through one gateway, one router and one deterministic executor.

Status: **experimental, off by default.** Start Amor with `AMOR_NAV_ENGINE=1` to route the CRM caller lookup through it and to enable the `nav:*` IPC.

## Documents

| Document | What it covers |
|---|---|
| [ARCHITECTURE.md](./ARCHITECTURE.md) | Assessment of today's navigation (AS-IS), the engine (TO-BE), diagrams, schemas, state machine, events |
| [DECISIONS.md](./DECISIONS.md) | Architecture decision records ADR-001 … ADR-008 |
| [SECURITY.md](./SECURITY.md) | Security model: each requirement, where it is enforced, which test proves it |
| [ROLLOUT.md](./ROLLOUT.md) | Feature flags, phases, exit criteria, rollback |
| [REFERENCES.md](./REFERENCES.md) | Open-source projects reviewed (URL, commit SHA, licence, what was adopted) |
| [benchmark-results.md](./benchmark-results.md) | Latest benchmark run (generated) |

## Code

| File | Role |
|---|---|
| `src/navigation/types.ts` | Requests, observations, actions, conditions, workflows, events, outcomes |
| `src/navigation/pageRuntime.ts` | In-page half: compact page model, change hash, locator resolution, batched actions |
| `src/navigation/observation.ts` | Driver port, typed observations, meaningful-change detection, model-facing page summary |
| `src/navigation/semantic.ts` | Business concepts ⇄ any field label (no model) |
| `src/navigation/planner.ts` | Page planning; model field resolver (constrained output) and its simulated stand-in |
| `src/navigation/executor.ts` | Deterministic executor: batches, approvals, idempotency, cancellation, waits |
| `src/navigation/router.ts` | Strategy choice with reasons and skips |
| `src/navigation/engine.ts` | Gateway, state machine, strategies, self-healing, objective handlers |
| `src/navigation/registry.ts` | Versioned workflow registry, lifecycle, scope, leak refusal |
| `src/navigation/business.ts` | Business workflows (what), separate from navigation plans (how) |
| `src/navigation/providers.ts` | API/MCP connector port; realtime visual port (Gemini Live adapter, unavailable) |
| `src/navigation/telemetry.ts` | Stage P50/P95 and KPIs |
| `src/crm/recipeWorkflow.ts` | CRM caller lookup as the first learned workflow |
| `electron/navigationService.ts` | Main-process host: flag, file-backed registry, scope, model config |
| `electron/crmNavigator.ts` | CRM view; per-scope browser profile; lookups via the engine when on |

## Run

```bash
npm test                 # unit tests (includes src/navigation/navigation.test.ts)
npm run test:nav-e2e     # 15 scenarios in headless Chromium against made-up apps
npm run test:crm-e2e     # CRM lookup, including the engine learning and replaying the search
npm run bench:nav        # same scenarios, 3 runs each → docs/navigation/benchmark-results.{md,json}
```

Playwright is not an app dependency; the e2e and bench scripts resolve it at run time (`NODE_PATH=$(npm root -g)` with a global install, or a local one).

## What the benchmark says (2026-12-17, headless Chromium, local test apps)

- A 15-field customer form is filled, verified and saved in **~0.5 s** with **zero model calls**, on the first visit and on replay. Most of that is the app itself (≈0.29 s waiting for load and the save).
- The same form driven the way Amor's Navigator works today (snapshot → model → one action, repeated) took **~20.8 s** with 17 model calls, **using a simulated 1.2 s model**. That is a stand-in, not a measurement of a real model; real-model numbers must be measured separately (rollout phase 2).
- Unfamiliar labels: structured mapping stops and names the fields it couldn't place (it never saves a partial record). With a model available, one call places the leftovers (~1.5 s with the simulated model) and the replay after that needs no model (~0.3 s).
- A redesign that changes every id and name replays unchanged (labels + concepts). A redesign that renames a field is repaired in one step with one model call, saved as v2, and v2 replays with none.
- First visit and replay cost about the same here because structured discovery needs no model either; the replay's value is skipping planning on harder apps and the verified, versioned plan.
