# Warm Intelligence — Components

## Shared UI (`src/components/ui/`)

| Component | Purpose | Key variants / props |
|-----------|---------|----------------------|
| `Button` | Text actions | `default`, `primary`, `danger`, `mic` (+ `active`) |
| `IconButton` | Icon-only controls | requires `label` (accessible name); `active` |
| `Badge` | Compact status labels | `default`, `success`, `danger`, `info` |
| `StatusIndicator` | Connection / health dot | `ok`, `bad`, `warn`, `busy`, `idle` |
| `ThemeToggle` | Cycle light → dark → system | uses Lucide Sun / Moon / Monitor |
| `LoadingIndicator` | Indeterminate spinner | semantic accent ring |
| `EmptyState` | Empty list / panel copy | title + description + optional action |
| `ErrorState` | Error panel copy | alert role |
| `ActivityChip` / `ActivityStack` | Concurrent activity labels | `calling`, `browser`, `listening`, `thinking` |

CSS classes (`.btn`, `.icon-btn`, `.pill`, `.input`, `.chip`, `.tab`, `.card`, …) remain the styling contract. React wrappers compose those classes.

## Feature components

| Component | Role |
|-----------|------|
| `CompanionAvatar` | Amor calligraphic heart (WITH AMOR coral `#E06D6A`); moods idle / listening / thinking / speaking / error |
| `Composer` | Command input, optional chips / mic (dial lives on Calls desk) |
| `CallWorkspace` | In-call layout: status, contact card, tabs, transcript, insights strip, controls |
| `CallsWorkspace` | Telephony desk: recent contacts, E.164 dial, live call + transcript |
| `CallHeader` | In-call status strip (On a call · context) + LIVE badge |
| `CallContactCard` | Compact policy / premium / opportunity card during a live call |
| `CallControlsBar` | Hold (PTT), Mute, Keypad, Notes, End call, timer |
| `LiveInsightsStrip` | Topic chips from live insights |
| `ListeningBar` | Listening / speaking indicator with waveform |
| `CrmGatherPanel` | Thin horizontal CRM gather progress: status + track + icon steps |
| `CrmLookupPanel` | Goal 1 caller lookup in the broker's CRM (status, host, icon steps); also shows the new-client steps (I-21) |
| `NewClientPanel` | I-21 new-client checklist: the CRM's own required fields tick off (✓ / ○) as heard on the call, `heard 00:12` / `dialed` / `edited` source in mono, inline Edit, warning-tinted “Still missing” banner that turns success-tinted when complete, primary “Save to CRM” disabled until complete. Stands in for `CallContactCard` until the broker saves |
| `LiveTranscript` | Live bubble lines + jump-to-live |
| `CustomerProfileCard` | CRM-style profile (detailed / expandable) |
| `RichMessage` | Markdown agent bubbles |
| `TypingBubble` | Lean three-dot working/typing indicator in chat strips |
| `BrowserHostSlot` | WebContentsView overlay slot |

## Amor shell

| Component | Role |
|-----------|------|
| `ApplicationShell` | Persistent header + main + right toolbar chrome |
| `ApplicationHeader` | Live dot + minimize + brand on the left; cancel / media on the right |
| `AgentToolbar` | Main Amor + executors (Navigator, Lessons) + OpenBot bots + Calls + settings |
| `AgentAvatar` / `AgentToolbarItem` | Animated tinted faces; Amor hub keeps **heart** (Amor rose), Lessons uses GraduationCap glyph + magenta; specialists use funny silhouettes + unique tints; short captions |
| `CommandInput` | Contextual wrapper over `Composer` |
| `HomeWorkspace` | Greeting, priorities, morning CTA (non-op), quick actions |
| `DailyPriorities` / `QuickActions` | Compact home building blocks |
| Workspaces (`Calls` / `Browser` / `Lessons` / `Agent` / `Agents` / `Settings` / `PostCall`) | Main content views |
| `AgentsWorkspace` | Cloud-synced bot catalog: list hub + specialists, create/edit instructions/delete |
| `LessonsWorkspace` | Teach-by-demo catalog + desktop capture; Open Settings, then + in that window to choose Amor.app (outbound arrow, no Settings mock) |

### Lessons rail pattern

Amor Lessons is a **pinned middle-rail executor** (same slot pattern as Navigator), not a bottom `IconButton`.

- Order: Amor → Navigator → **Lessons** → specialists → Calls / + / Settings.
- Identity: `amor-lessons`, caption **Lessons**, reserved tint **magenta**, Lucide `GraduationCap`.
- Selecting the rail opens `{ type: "lessons" }` (`LessonsWorkspace`): permission strip, catalog from hub reconcile, Start / Stop / Marker / Discard / **Run**, pending-upload retry.
- Capture is **desktop** (full screen + global input). Gate Start/Run on Screen Recording + Accessibility for Amor.app, and gate Run on a configured Settings model. Do not auto-focus Navigator when opening Lessons.
- Start / stop / discard / Run must never hang up an active SIP call.
- `SettingsWorkspace` Model section: provider preset, model id, base URL, API key (persisted locally; `AMOR_LLM_*` overrides).

See [docs/amor-shell.md](../amor-shell.md) and [docs/lessons.md](../lessons.md).

## Usage rules

1. Prefer shared UI wrappers for new controls.
2. Do not introduce parallel button/input styling.
3. Destructive actions (hang up / End) use `danger`.
4. Primary filled actions use Deep Blue (light) / Electric Blue (dark) via `--btn-primary-*` for AA contrast with white text.
5. Document new reusable patterns in this file when they land.
