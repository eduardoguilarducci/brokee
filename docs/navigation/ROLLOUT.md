# Navigation engine: rollout

| Phase | Flag | Scope | Exit criteria |
|---|---|---|---|
| 0 (this PR) | `AMOR_NAV_ENGINE=1`, off by default | CRM caller lookup via the engine; `nav:*` IPC for forms on the CRM view; benchmark + e2e in CI-able scripts | All e2e scenarios pass; lookup p50 no slower than PR #15 on BayDesk; no customer values in `amor-nav-workflows.json` |
| 1 | on for internal builds | Navigator UI: strategy, reuse, approvals and takeover buttons; Settings troubleshooting view (`nav:summary`) | Workflow reuse rate > 60% on repeated lookups; zero unapproved consequential actions |
| 2 | on for pilot brokers | Route Navigator browser intents and Lesson replays through the gateway (lessons compile to workflows); measure real-model latency for the adaptive path | Model calls per completed request < 0.3; repair rate < 10%; real-model benchmark published next to the simulated one, labelled separately |
| 3 | `AMOR_NAV_REALTIME=1` | Gemini Live adapter for visual-only surfaces (carrier PDFs, Citrix/remote desktops); compare with OpenAI Realtime behind the same port | Visual path only used when structure fails; p95 within the call's budget |
| 4 | default on | Org-shared registry sync (opt-in), API/MCP connectors for CRMs that offer them | — |

Rollback: unset `AMOR_NAV_ENGINE`. The CRM lookup falls back to its direct path and its recipe file, which the engine keeps writing.
