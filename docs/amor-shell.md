# Amor application shell

Persistent Electron companion chrome: **header + dynamic main workspace + OpenBot agent toolbar**.

## Layout

| Region | Role |
|--------|------|
| Application header | Brand + status, live badges, interrupt / minimize / connection |
| Main workspace | Switches by `WorkspaceView` without unmounting operational services |
| Right toolbar | Main Amor (home) + Navigator + OpenBot bots + **Calls** + Settings |

Default panel size: **650 × 960** (~155% of the original compact shell). Float avatar mode is unchanged.

## Workspace views

Defined in `src/state/workspaceNavigation.ts`:

```ts
type WorkspaceView =
  | { type: "home" }
  | { type: "calls" }
  | { type: "browser"; sessionId?: string }
  | { type: "lessons" }
  | { type: "agent"; botId: string }
  | { type: "agents" }
  | { type: "settings" }
  | { type: "post_call"; sessionId: string };
```

**Calls** is the SIP telephony desk (recent customers, dial pad, live transcript). Home no longer hosts dial UI.


Navigation must **not** terminate calls, browser tabs, or agent turns. Subscriptions live in `useCompanionSession` at the App root.

### Adding a workspace

1. Extend `WorkspaceView` (exhaustive switches will fail compile until updated).
2. Add a view under `src/workspaces/`.
3. Route it in `src/App.tsx` inside the workspace `switch`.
4. Optionally add a toolbar or header entry that calls `setWorkspace(...)`.

## Dynamic OpenBot agents

Right-toolbar middle section lists **real OpenBot bots** from `agent:list-bots` / `bots-changed`.

- **Main Amor** = OpenBot hub teammate from `ensureDefaultBot` (named **Amor**). Selecting it opens **Home**. Toolbar caption: **Amor**; color reserved **blue**.
- **Amor (hub)** owns the central transcript. User asks here; final answers land here. Amor creates specialists via native OpenBot tool `openbot.create_agent` (not a companion-only shortcut).
- **Amor Navigator** stages in the background for browse intents (toolbar badge + log). The live embedded browser stays hidden until the user clicks the Navigator icon — no automatic workspace/focus switch. When the turn finishes, the Navigator result is posted back to the hub chat. Toolbar caption: **Amor Navigator**; color reserved **cyan**.
- **Amor Lessons** opens `{ type: "lessons" }` for teach-by-demo capture on the **Mac desktop** (Screen Recording + Accessibility on Amor.app). Toolbar caption: **Lessons**; color reserved **magenta**; glyph GraduationCap. Start / stop / discard / Run never hang up a call. Run drives the desktop through Amor’s own `amor_desktop` + Navigator browser tools, using the model from Settings. See [docs/lessons.md](./lessons.md).
- **Sub-bots** appear when created (`openbot.create_agent`, toolbar `agent:create-bot`, or OpenBot store). Selecting one opens `{ type: "agent", botId }`. Each shows its **name under the tinted avatar**; companion `createBot` assigns a distinct non-reserved `avatarColor`. Agent workspace can rename and recolor specialists (hub/navigator/lessons identity stays system-owned).
- Full-access notice lives only under **Settings**.

Adding a future executor: extend `ExecutionKind` in `src/state/executionAgents.ts`, spawn it from the relevant OpenBot/Voicee event (same pattern as Navigator), and flush its result into `pushChat(..., source)`.

Status dots map from turn events (`running` / `completed` / `failed`).

## Command input

`CommandInput` wraps `Composer` with context placeholders and disables the mic during active calls.

## Related docs

- Design system: [docs/design-system/README.md](./design-system/README.md)
- Components: [docs/design-system/COMPONENTS.md](./design-system/COMPONENTS.md)
