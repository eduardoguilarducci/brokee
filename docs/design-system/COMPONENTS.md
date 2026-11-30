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
| `CompanionAvatar` | Organic rounded blob agent identity (accent blue); moods idle / listening / thinking / speaking / error |
| `Composer` | Command input, optional chips / mic (dial lives on Calls desk) |
| `CallWorkspace` | In-call layout: status, contact card, tabs, transcript, insights strip, controls |
| `CallsWorkspace` | Telephony desk: recent contacts, E.164 dial, live call + transcript |
| `CallHeader` | In-call status strip (On a call · context) + LIVE badge |
| `CallContactCard` | Compact policy / premium / opportunity card during a live call |
| `CallControlsBar` | Hold (PTT), Mute, Keypad, Notes, End call, timer |
| `LiveInsightsStrip` | Topic chips from live insights |
| `ListeningBar` | Listening / speaking indicator with waveform |
| `CrmGatherPanel` | Thin horizontal CRM gather progress: status + track + icon steps |
| `LiveTranscript` | Live bubble lines + jump-to-live |
| `CustomerProfileCard` | CRM-style profile (detailed / expandable) |
| `RichMessage` | Markdown agent bubbles |
| `BrowserHostSlot` | WebContentsView overlay slot |

## Brokee shell

| Component | Role |
|-----------|------|
| `ApplicationShell` | Persistent header + main + right toolbar chrome |
| `ApplicationHeader` | Live dot + minimize + brand on the left; cancel / media on the right |
| `AgentToolbar` | Main Brokee + executors (Navigator) + OpenBot bots + Calls + settings |
| `AgentAvatar` / `AgentToolbarItem` | Tinted Brokee avatars with execution status |
| `CommandInput` | Contextual wrapper over `Composer` |
| `HomeWorkspace` | Greeting, priorities, morning CTA (non-op), quick actions |
| `DailyPriorities` / `QuickActions` | Compact home building blocks |
| Workspaces (`Calls` / `Browser` / `Agent` / `Settings` / `PostCall`) | Main content views |

See [docs/brokee-shell.md](../brokee-shell.md) for navigation and multi-bot rules.

## Usage rules

1. Prefer shared UI wrappers for new controls.
2. Do not introduce parallel button/input styling.
3. Destructive actions (hang up / End) use `danger`.
4. Primary filled actions use Deep Blue (light) / Electric Blue (dark) via `--btn-primary-*` for AA contrast with white text.
5. Document new reusable patterns in this file when they land.
