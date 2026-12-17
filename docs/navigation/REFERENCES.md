# Open-source references reviewed

Reviewed as read-only data (shallow clones, December 2026). No code was copied; patterns were re-implemented in Amor's own code. Licences verified from each repository's LICENSE file.

| Project | URL | Commit reviewed | Licence | Files reviewed | Patterns adopted | Limitations for Amor |
|---|---|---|---|---|---|---|
| Freefall | https://github.com/walidboulanouar/freefall | 4ddb9ab5ba59b7576f63ae4d8a7423344bd25bee | MIT | `src/freefall/server/{dispatch,session,routines}.py`, `src/freefall/elements.py`, `src/freefall/instant.py`, `protocol/freefall-protocol.v1.json`, `BENCHMARKS.md` | Per-stage clocks; `stale_target` rejection tied to the frame/state version; routines resolved by role + label with input placeholders; allow/confirm/block safety events with timeout = deny; secure fields excluded from element lists; local instant commands with no model; benchmarks that label stand-in models | Python + Swift, screen/AX based; whole-Mac scope (Amor's L-04), not web-form speed |
| Opensky | https://github.com/saadkamal/opensky | 555e01187c0e506b66cf186341f3ff167648475c | MIT | `app/workflows.js`, `app/gemini.js`, `app/gemini-wire.js` | Workflows compiled with `{{field}}` placeholders (no values stored); skip unchanged frames; never pair a tool result with a frame captured before the action; cancel the running batch on a new turn; late responses never trigger input | Gemini-Live-centric screen loop; Electron/Node like Amor but visual-first |
| Stagehand | https://github.com/browserbase/stagehand | 46cdc650edb2a7e1fb752fd0daa125a97dd3ebb7 | MIT | `README.md`, `packages/protocol/schemas.ts` | observe → act split; cache resolved actions and replay them without the model; self-heal when a cached action fails | Model in the loop for each new action; cloud browser oriented |
| Playwright MCP | https://github.com/microsoft/playwright-mcp | 5b6f4fc2ab044b3029b0910bb187e1b2f34241d7 | Apache-2.0 | `README.md` (tool and snapshot docs) | Accessibility-snapshot page model with element refs instead of screenshots; refs valid only for the current snapshot | Designed as a model-facing tool server, one call per action |
| Playwright | https://github.com/microsoft/playwright | d4b2d94168e1ccf49a2e1105cef3f2fec7f342a0 (via `git ls-remote`, not cloned) | Apache-2.0 | — | Used only as the test/benchmark browser (pre-installed Chromium) | Not an app dependency |

Nothing proprietary from OpenAI's Sky or any other closed product was used; no undocumented endpoints are called.
