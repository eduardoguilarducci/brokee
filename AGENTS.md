# Agent instructions — voicee-agent

## Product invariants

- Keep **Voicee Go** intact; do not edit the sibling Go tree for companion UI work.
- Cancelling an agent turn must **not** hang up a call.
- Mute / hangup go through Voicee REST (UI or explicit `voicee.hangup`).
- Preserve Electron transparency for float mode, drag / no-drag regions, IPC contracts, and renderer isolation.

## Warm Intelligence Design System (mandatory)

Before modifying any UI (CSS, TSX layout, icons, themes, or shared components):

1. Read `docs/design-system/README.md` and the linked specs as needed.
2. Use **approved semantic / component design tokens** from `src/design-system/`.
3. **Never** introduce hardcoded visual values (hex, rgb/rgba for brand/UI colors, ad-hoc radii/spacing) outside approved token definition files.
4. Reuse existing shared components (`src/components/ui/` and feature components) before inventing parallels.
5. Maintain **light**, **dark**, and **system** theme compatibility; keep theme sync working across Electron windows.
6. Preserve accessibility: focus rings, labels for icon-only controls, AA contrast, reduced motion.
7. Follow the established typography and spacing scales.
8. Do not introduce unauthorized colors, fonts, shadows, or icon libraries (Lucide is the standard).
9. Document new reusable patterns in `docs/design-system/COMPONENTS.md`.
10. Preserve visual consistency across float and panel chrome.
11. Validate before done: `npm run lint:design-system`, `npm run typecheck`, and a renderer smoke of affected surfaces (float, panel, call, themes).

Do not duplicate the full Design System specification in other instruction files — link here and to `docs/design-system/`.

## Engineering notes

- Renderer entry: `src/main.tsx` → `App.tsx`; styles via `src/styles.css` importing the Design System.
- Theme boot (anti-flicker): `public/theme-boot.js` + `src/theme/theme.ts` + `companion:get-theme` / `set-theme` IPC.
- Prefer focused diffs; do not restructure the app or add Tailwind/Storybook unless explicitly justified.
