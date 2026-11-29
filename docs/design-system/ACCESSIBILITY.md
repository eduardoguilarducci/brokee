# Warm Intelligence — Accessibility

## Contrast

- Target **WCAG AA** for text and interactive controls.
- Filled primary buttons use **Deep Blue** (`#2055D9`) in light theme (and Electric Blue in dark) so white labels meet AA at small sizes.
- If a decorative brand color fails contrast, map the **semantic** token to an accessible derivative — do not keep a failing decorative value.

## Focus and keyboard

- Global `:focus-visible` uses `--focus-ring`.
- Icon-only controls require an accessible `label` (`IconButton`).
- Float avatar is keyboard-activatable (Enter / Space opens panel).
- Interactive regions use `.no-drag`; chrome drag uses `.drag` (`-webkit-app-region`).

## Screen readers

- Avatar exposes `role="img"` and mood via `aria-label`.
- Status dots expose `aria-label` / `title`.
- Live transcript uses `role="log"`; empty/error states use `status` / `alert`.
- Mic button exposes `aria-pressed`.

## Motion

Respect `prefers-reduced-motion` — see `src/design-system/animations.css`.

## Display scaling

Typography and control heights use px tokens sized for desktop density (14px body, 36–40px controls). Validate UI at common Electron/DPI scales when changing layout.
