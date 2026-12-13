# QuantFlow design system

Status: foundation only. The Smoked glass theme and its tokens exist. A glass component library and a page-by-page redesign have not been built; see `docs/UI-UX-PROGRESS.md` for what is done.

## Principles
- Function first. Every control keeps working in every theme. No fake data, fake success states or decorative numbers.
- Glass is a theme, not a rewrite. Selecting **Smoked glass** under Settings > Appearance changes colours, surfaces and motion through CSS variables. Midnight, Graphite and Daylight are untouched.
- Readable before beautiful. Text colours are tested against the lightest possible backdrop (`apps/web/src/glass-contrast.test.mjs`).
- Cheap to render. Only the outermost panel blurs. Nested panels use a solid fill. Blur is 10px on phones.

## Tokens (`apps/web/src/glass.css`)
| Group | Tokens |
| --- | --- |
| Colour | `--bg --surface --surface-alt --sidebar --line --line-strong --ink --muted --accent --accent-ink --active --active-ink --secondary --warning --error --up --down --ok` |
| Glass | `--glass-fill --glass-fill-strong --glass-edge --glass-edge-soft --glass-highlight --glass-blur --glass-saturate --glass-shadow` |
| Motion | `--ease-spring --ease-out --dur-fast --dur` |
| Shape | `--radius-panel --radius-control` |

Spacing and control height tokens (`--space-1..6`, `--control-height`) come from `style.css` and are shared by all themes.

## Accessibility
- Contrast: body, muted and status text reach 4.5:1 on solid surfaces and on blurred glass over the brightest backdrop. Field borders reach 3:1. Enforced by the unit test.
- Focus: a 2px accent outline with 3px offset on buttons and fields.
- `prefers-reduced-motion`: transitions and animation are removed.
- `prefers-reduced-transparency` and browsers without `backdrop-filter`: solid fill, no blur.
- `forced-colors`: panels use system colours.

## Not yet done
- Reusable glass components (surface, tabs, dialog, toast, switch) and shared spring-physics motion.
- Redesign of each page. Many tracker items ask for page-specific work.
- Measured Core Web Vitals and screenshots at desktop, tablet and phone sizes. Browser tests run in CI only; no performance numbers have been collected.
- Comparison with the zerowing.in PRISM and OPTIC references. A static fetch of the PRISM page shows nine micro-interactions built with vanilla web components, SDF maths and spring physics, and no stated licence for the download. How they look and feel cannot be judged from text, so none of their code was copied. Check their licence before reusing anything.
