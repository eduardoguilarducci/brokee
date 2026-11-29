# Warm Intelligence Design System

Official design system for the voicee-agent Electron companion.

## Adoption

1. Read this folder before changing any UI.
2. Consume **semantic** or **component** tokens — never hardcode colors, radii, or spacing in components.
3. Prefer shared components under `src/components/ui/` and existing feature components.
4. Verify light, dark, and system themes after visual changes.
5. Run `npm run lint:design-system` and `npm run typecheck` before considering UI work done.

## Documentation map

| Document | Contents |
|----------|----------|
| [DESIGN_SYSTEM.md](./DESIGN_SYSTEM.md) | Visual identity, 60–30–10, typography, spacing, geometry, icons |
| [DESIGN_TOKENS.md](./DESIGN_TOKENS.md) | Palette, primitive / semantic / component tokens, theme mappings |
| [COMPONENTS.md](./COMPONENTS.md) | Approved components, variants, usage |
| [INTERACTION_STATES.md](./INTERACTION_STATES.md) | Interaction patterns, agent states, motion |
| [ACCESSIBILITY.md](./ACCESSIBILITY.md) | Contrast, focus, keyboard, reduced motion |

## Source of truth

| Layer | Path |
|-------|------|
| Primitive tokens | `src/design-system/tokens.css` |
| Semantic + component tokens / themes | `src/design-system/themes.css` |
| Typography utilities | `src/design-system/typography.css` |
| Motion | `src/design-system/animations.css` |
| Application styles | `src/styles.css` |
| Theme runtime | `src/theme/theme.ts`, `public/theme-boot.js` |
| Shared UI | `src/components/ui/` |

Do not duplicate token hex values in TypeScript, Tailwind, or component files.
