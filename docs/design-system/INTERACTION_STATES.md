# Warm Intelligence — Interaction states

## Control states

| State | Visual treatment |
|-------|------------------|
| Default | Semantic surface + border |
| Hover | `--fill-hover` / stronger border |
| Active | Slight scale (0.98) + `--fill-active` |
| Selected / on | `--fill-selected` + accent border |
| Focus | `:focus-visible` 2px `--focus-ring` |
| Disabled | `--btn-disabled-opacity` (0.45), no pointer |
| Loading | `LoadingIndicator` / progress bar using `--agent-accent` |
| Success / warning / error | Semantic color tokens only for meaningful status |

Do not rely on color alone — pair with labels, icons, or text (e.g. ActivityChip + StatusIndicator).

## Agent moods (`CompanionAvatar`)

| Mood | Rest color language | Motion |
|------|---------------------|--------|
| Idle | WITH AMOR coral calligraphic heart, Grok-like white tilted eye marks | Snappy bounce / squash-pulse / sparkle |
| Listening | Brighter rose body + soft ring | Faster bounce, taller eyes |
| Thinking | Deeper rose mix | Pupil “think” glance |
| Speaking | Rose crystal aura | Even faster bounce |
| Error | Danger → warning gradient | Squinted eyes |

## Concurrent product states

Multiple activities may run together. They are shown as independent `ActivityChip`s — none silently overrides another:

| Activity | Chip |
|----------|------|
| Active phone call | `calling` |
| Browser automation | `browser` |
| Mic / listen mode | `listening` |
| Agent turn / tools | `thinking` |

Panel chrome also reflects presentation (`state-listening`, `state-call`, `state-browser_overlay`) via border accent without hiding chips.

## Motion

| Kind | Duration |
|------|----------|
| Fast interaction | 150ms |
| Standard transition | 250ms |
| State / enter | purposeful ease (`--wi-ease-standard`) |

`prefers-reduced-motion: reduce` disables avatar loops, pulses, and long transitions (`animations.css`).
Idle float uses minimal motion; avoid decorative animation when the companion is resting.
