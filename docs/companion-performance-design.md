# Amor companion performance

The companion feels slow on everyday click and navigation because almost all UI state lives in one session hook, so cheap timers, IPC gaze polls, keystrokes, and call/browser events re-render the whole shell. This pass locks a **structural refactor** of that hook, carved by **update frequency** (HotUI / Domain / Chrome), delivered as a **strangler** that extracts hot paths first. Gaze IPC strategy and the exact migration sequencing still need a decision before coding those slices (see Deferred).

## Terms

- **session hook** — The mega-hook `useCompanionSession` (~2.6k lines) that holds ~60 `useState` values and feeds all of `App`. Avoid: “store global”, “zustand”.
- **gaze sampler** — The `useEyeGaze` rAF loop that moves pupils; in float mode it queries the cursor via IPC `companion:cursor-client-point` at ~30 Hz **per** `CompanionAvatar`. Avoid: “eye tracking hardware”.
- **render isolation** — Keeping high-frequency state (composer draft, duration tick, transcript partials, gaze) from re-rendering the full shell. Avoid: “micro-otimização” as the only framing.

## Why

O app está lento no uso diário. A dor relatada não é um único workspace: **em todo o app, tudo ao clicar e navegar**. O objetivo desta grill é analisar causas reais no código e decidir quais melhorias priorizar **antes** de implementar.

## Locked decisions

### Q1 — Onde a lentidão incomoda

**Decision: em todo o app — cliques e navegação (resposta livre).**

| Option | ux | correct | risk | cost |
| --- | --- | --- | --- | --- |
| A Digitar / ditar no composer | good | good | good | good |
| B Idle / shell pesado | good | good | good | good |
| C Durante chamada | good | good | mixed | mixed |
| D Navigator / overlay | mixed | mixed | mixed | mixed |

Rejected as sole focus: treating only composer (A), only idle tick (B), only call (C), or only Navigator (D). Any single-surface tactical pass would miss the reported “everywhere” interaction cost. Implication: prioritize **global render funnels** (session hook re-renders, multiplied gaze IPC, shell-wide effects) over feature-local polish.

### Q2 — Profundidade de fix nesta passagem

**Decision: C — refator estrutural do session hook agora.**

| Option | ux | correct | risk | cost |
| --- | --- | --- | --- | --- |
| A Só quick wins táticos | good | good | good | good |
| B Quick wins + isolation leve (Context) | good | good | mixed | mixed |
| **C Refator estrutural do session hook** | **mixed** | **mixed** | **poor** | **poor** |

Rejected **A**: leaves the single funnel intact; any remaining `setState` still paints shell + toolbar + gazes. Rejected **B** (agent lean): user explicitly chose deeper structure over a lighter Context split. Trade-off accepted: higher regression risk around call/OpenBot/lessons invariants; must be mitigated by strangler sequencing (see Deferred Q5 lean).

### Q4 — Como fatiar o session hook

**Decision: B — por frequência de update.**

| Option | ux | correct | risk | cost |
| --- | --- | --- | --- | --- |
| A Por domínio (Call/Chat/Browser/Lessons/Shell) | mixed | good | mixed | mixed |
| **B Por frequência (HotUI / Domain / Chrome)** | **good** | **good** | **good** | **good** |
| C Store externa com selectors (ex. Zustand) | good | mixed | mixed | mixed |

Rejected **A**: domain modules organize code but a hot update inside one domain provider can still bathe `App` if subscription granularity is coarse. Rejected **C**: new dependency and larger migration; also conflicts with settled vocabulary (avoid naming the solution as a global Zustand store). **B** isolates 1–30 Hz UI churn from slower domain snapshots and chrome navigation. Mitigate opacity by keeping domain-named folders *inside* HotUI / Domain / Chrome.

**Target shape (locked intent):**

1. **HotUI** — composer draft, call duration clock, transcript partials, shared gaze sampler, typing/busy indicators that must update often without rebuilding workspaces.
2. **Domain** — call record, chat history commits, bots/executors, lessons catalog/capture results, quotes/CRM snapshots, OpenBot event application.
3. **Chrome** — workspace route, panel open/float, presentation size, theme-adjacent shell flags that change on navigation.

## Routine choices

_None beyond the locked decisions above; remaining items were left open at Finish._

## Verified facts (from codebase)

These were established by reading the tree, not by asking:

1. **`useCompanionSession` is the render funnel.** ~60 `useState` hooks; `App` consumes one `session` object. No `React.memo` on shell children. Inactive workspaces unmount via `switch`, but any session update re-renders the active tree including toolbar faces and markdown.
2. **Global 1 Hz `setTick`.** `setInterval(..., 1000)` always runs; `tick` is only referenced as `void tick`. `durationLabel` uses `Date.now()` and only needs a clock while `call.state === "ESTABLISHED"`. Idle still re-renders the whole app once per second.
3. **Composer draft is session state.** `command` + `setCommand` live in the session hook; `CommandInput`/`Composer` call `onChange` every keystroke; speech interim results do the same. Each character re-renders shell + gazes + visible `RichMessage`s.
4. **Multiplied gaze IPC.** Every `CompanionAvatar` enables `useEyeGaze`. Toolbar presents `variant: "face"` for Home, Navigator, and specialists. Each instance runs rAF and, on even frames, `companion:cursor-client-point` (main: `screen.getCursorScreenPoint` + content bounds). N faces ≈ N×~30 invokes/s, plus `getBoundingClientRect` per eye per frame.
5. **`RichMessage` is expensive and unmemoized.** Agent text matching markup runs `react-markdown` + `remark-gfm` + `rehype-raw` + `rehype-sanitize`. Plugin arrays and `components` are recreated every render. Visible hub/agent/navigator strips reparse on every parent render.
6. **Streaming does not paint tokens.** `conversation-delta` mostly sets `agentState` to `"speaking"`; React bails after the first. Full text arrives later via `conversation` / `pushChat`, then one markdown parse + `scrollIntoView({ behavior: "smooth" })` outside browser workspace.
7. **Call transcript partials are session-wide.** `transcription.partial` always `setLines` / `setTxState` in the session hook; only Calls reads `lines`, but Home/Settings/Browser still re-render.
8. **Quote confirmation poll (1.5 s)** invokes `browser:read-active-text` (`document.body.innerText` up to 12k) and can `pushNavigatorLog` duplicate rows, waking `BrowserHostSlot` ResizeObserver → overlay bounds IPC.
9. **Lesson recording** polls `lessonStatus` every 500 ms into session state (full app re-render); `LessonsWorkspace` also runs a useless local `setTick` every 500 ms.
10. **Browser overlay path is already deduped** (2 px tolerance, 48 ms coalesce) but still moves when chat/log layout shifts; title/`browser-changed` events can still commit tab state and re-render the shell.
11. **Window is opaque today** (`transparent: false`); float drag `move-by` hits main `setPosition` + display clamp per pointer move; avatar CSS uses ongoing blur/morph animations.

## Risks

- Structural refactor (Q2→C) can regress **mute / hangup / cancel-must-not-hang-up**, WebRTC attach, OpenBot turn lifecycle, and Navigator overlay blink guards.
- Frequency boundaries (Q4→B) that leak Domain writes into HotUI subscribers recreate today’s problem under new names.
- Shipping gaze/throttles or markdown memos *without* extracting HotUI can look “done” while click/navigation jank remains.
- Quote poll + overlay interaction can look like “Navigator bugs” when the root cause is session-wide re-render + log append.
- Dev `StrictMode` doubles effects; measure performance in production/`electron .` builds, not only Vite HMR.

## Deferred

- **Q3 — Gaze fora da janela (IPC de cursor)** — implemented lean **A** (`src/hotui/gazeCursor.ts`: one shared sampler ~12.5 Hz). Reopen only if float gaze should become pointer-only or toolbar-static.
- **Q5 — Estratégia de migração** — strangler lean **A** continued: HotUI (`src/hotui/`) plus Domain/Chrome selectable stores (`src/domain/`, `src/chrome/`) with `CompanionRuntime` + memoized `AppShell` panes. `useCompanionSession` remains the writer/effects runtime; UI subscribes by selector.

## Open threads

- `useCompanionSession` writes each domain and chrome field through `setDomain`, `patchDomain`, and `setChrome` in `src/domain/sessionFields.ts`. Derived fields (`callActive`, bot split, navigator status, `commandTargetBotId`, presentation) publish in that same commit.
- Assistant tokens paint as plain text from `src/hotui/streamingReplyStore.ts`, throttled to about 20 Hz in the browser. A final `conversation` event clears that text, appends one chat line, and speaks when speak-replies is on.
- Measurement plan (Chromium performance panel / Electron `performance` marks) to prove each strangler step.
