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
| `Composer` | Dial field, quick chips, command input, mic |
| `CallWorkspace` | In-call layout: header, tabs, transcript, profile, insights, quotes |
| `CallHeader` | Caller identity, duration, mute / PTT / End |
| `LiveTranscript` | Live lines + jump-to-live |
| `CustomerProfileCard` | CRM-style profile |
| `RichMessage` | Markdown agent bubbles |
| `BrowserHostSlot` | WebContentsView overlay slot |

## Usage rules

1. Prefer shared UI wrappers for new controls.
2. Do not introduce parallel button/input styling.
3. Destructive actions (hang up / End) use `danger`.
4. Primary filled actions use Deep Blue (light) / Electric Blue (dark) via `--btn-primary-*` for AA contrast with white text.
5. Document new reusable patterns in this file when they land.
