# Warm Intelligence — Design tokens

Single source of truth: `src/design-system/tokens.css` (primitives) and `src/design-system/themes.css` (semantic + component + theme mappings).

## Official palette

### Brand and neutrals

| Token | Hex | CSS variable |
|-------|-----|--------------|
| Blush Sand | `#EFE3D9` | `--wi-blush-sand` |
| Soft Sand | `#F8F2ED` | `--wi-soft-sand` |
| Deep Sand | `#E3D3C6` | `--wi-deep-sand` |
| Sand Border | `#D9C9BD` | `--wi-sand-border` |
| Cocoa Brown | `#493027` | `--wi-cocoa-brown` |
| Muted Cocoa | `#806B60` | `--wi-muted-cocoa` |
| Electric Blue | `#2E6BFF` | `--wi-electric-blue` |
| Deep Blue | `#2055D9` | `--wi-deep-blue` |
| Soft Blue | `#DFE8FF` | `--wi-soft-blue` |
| Teal | `#0F9C8A` | `--wi-teal` (Navigator / secondary agents) |
| Soft Teal | `#D5F5EF` | `--wi-soft-teal` |
| White | `#FFFFFF` | `--wi-white` |
| Amor Rose Mist | `#FCE4E3` | `--wi-amor-rose-mist` (hub crystal) |
| Amor Rose Soft | `#EE8F8C` | `--wi-amor-rose-soft` |
| Amor Rose | `#E06D6A` | `--wi-amor-rose` (WITH AMOR brand / hub) |
| Amor Rose Deep | `#B84442` | `--wi-amor-rose-deep` |
| Fun Orange | `#FF8B4A` | `--wi-fun-orange` (specialist avatars) |
| Fun Yellow | `#F0C94D` | `--wi-fun-yellow` |
| Fun Green | `#3ECF8E` | `--wi-fun-green` |
| Fun Violet | `#8B7CFF` | `--wi-fun-violet` |
| Fun Magenta | `#F062A8` | `--wi-fun-magenta` |

### Dark theme primitives

| Token | Hex | CSS variable |
|-------|-----|--------------|
| Dark Cocoa | `#211A17` | `--wi-dark-cocoa` |
| Dark Surface | `#302622` | `--wi-dark-surface` |
| Dark Elevated | `#392D27` | `--wi-dark-elevated` |
| Dark Hover | `#493A33` | `--wi-dark-hover` |
| Dark Muted Text | `#B5A49A` | `--wi-dark-muted-text` |
| Dark Blue Surface | `#20345D` | `--wi-dark-blue-surface` |

### Semantic primitives

| Token | Hex | CSS variable |
|-------|-----|--------------|
| Success | `#27845C` | `--wi-success` |
| Warning | `#A86A19` | `--wi-warning` |
| Danger | `#C53D3D` | `--wi-danger` |

Accessible derivatives (`--wi-*-strong`, `--wi-*-soft`, Deep Blue for filled primary buttons with white label) live in `tokens.css`.

## Token layers

### Primitive

Raw values only: colors, type scale, spacing, radii, shadows, motion, control dimensions. Prefix: `--wi-*`.

### Semantic

Contextual contract shared by both themes:

- Surfaces: `--bg-primary`, `--bg-surface`, `--bg-elevated`, `--bg-sunken`, `--bg-overlay`
- Text: `--text-primary`, `--text-secondary`, `--text-inverse`, `--text-on-accent`
- Borders: `--border-default`, `--border-strong`, `--border-subtle`
- Actions: `--action-primary`, `--action-primary-hover`, `--focus-ring`, `--agent-accent`, `--agent-rest`
- Status: `--color-success`, `--color-warning`, `--color-danger` (+ bg/border variants)

### Component

Examples: `--btn-*`, `--input-*`, `--card-*`, `--overlay-*`, `--agent-avatar-*`, `--call-control-gap`, `--call-control-size`, `--call-end-size`, `--call-avatar-size`, `--status-dot-size`.

## Theme mapping

| Concern | Light | Dark |
|---------|-------|------|
| Dominant bg | Blush / Soft Sand | Dark Cocoa / Surface |
| Primary text | Cocoa Brown | Blush Sand |
| Accent | Electric / Deep Blue | Electric Blue |
| Agent rest body | Amor rose crystal gradients | Amor rose crystal gradients |
| Agent active body | Brighter Amor rose gradients | Brighter Amor rose gradients |

Apply via `document.documentElement.dataset.theme = "light" | "dark"`.
