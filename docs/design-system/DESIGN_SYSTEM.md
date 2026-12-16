# Warm Intelligence — Visual identity

## 60–30–10 composition

| Share | Role | Color |
|------:|------|-------|
| 60% | Foundation | **Blush Sand** (`#EFE3D9`) — backgrounds, surfaces, panels, negative space |
| 30% | Structure | **Cocoa Brown** (`#493027`) — typography, icons, navigation, agent rest identity |
| 10% | Intelligence | **Electric Blue** (`#2E6BFF`) — primary actions, focus, AI activity, listening/processing |

Treat proportions as visual composition guidelines, not strict pixel budgets.

## Themes

- **Light (default brand):** Blush Sand backgrounds, Cocoa Brown text, Electric Blue accent.
- **Dark:** Dark Cocoa backgrounds, Blush Sand text, Electric Blue accent.
- Preferences: `light` | `dark` | `system`, persisted in renderer `localStorage` and Electron `userData`, synchronized across windows via IPC.

Floating shell (`html` / `body` / `#root` / `.shell-float`) remains transparent for the Electron buddy window. Panel chrome uses semantic surface tokens.

## Typography

| Element | Size | Weight |
|---------|-----:|-------:|
| Display | 32px | 700 |
| Page title | 24px | 600 |
| Section title | 18px | 600 |
| Card title | 14px | 600 |
| Body | 14px | 400 |
| Button | 13px | 500 |
| Caption | 12px | 400 |
| Metadata | 11px | 500 |

Fonts: **Inter** (UI), **JetBrains Mono** (technical / E.164). Self-hosted via `@fontsource` for CSP compliance.

## Spacing and geometry

Spacing scale: **4, 8, 12, 16, 24, 32, 48px**.

| Token use | Value |
|-----------|------:|
| Small radius | 6px |
| Button / input radius | 8px |
| Card radius | 12px |
| Floating overlay radius | 20px |
| Agent avatar | Amor crystallized heart (pastel rose); specialists keep funny silhouettes |
| Standard control height | 36–40px |
| Compact controls | 28–32px |
| Borders | 1px |
| Icons | 16 / 20 / 24px |

Shadows are warm-toned and subtle. Avoid decorative gradients, heavy glass, and multi-layer glow. Selective glassmorphism is allowed on floating panel overlays when readability is preserved.

## Iconography

Standard library: **Lucide** (`lucide-react`). Do not mix additional icon libraries without documenting an exception.
