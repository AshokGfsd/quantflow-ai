# Interaction guidelines

Rules for how QuantFlow controls behave. They describe what the code does today; items not built yet are listed at the end and are not promised.

## Safety first
- A control never submits money-affecting work on hover, focus or a first tap that only reveals it. Paper and live orders keep their explicit submit buttons and server-side checks.
- Live trading stays locked. Nothing in the UI can enable it as a side effect of a visual control.
- Destructive or hard-to-undo actions (paper account reset, key removal) must name what will happen and need a deliberate confirmation. A hold-to-confirm or split-confirm control is planned for these but is not built; until then they use a plain confirm button.

## Money and numbers
- Users type rupees. The API receives whole paise. `RupeeInput` owns the conversion (`apps/web/src/paise.mjs`).
- A field starts empty. It shows an error only after the person touched it or the value is invalid, never on first paint.
- Totals shown before submit are computed with the same helper as the order (`orderTotalPaise`, `formatRupees`), so the preview equals what will be sent.
- Instruments are chosen by company name or symbol through the picker. Internal keys (for example `NSE_EQ|...`) never appear in captions, labels or accessible names.

## Language
- Labels are plain words ("crosses above", not `crossAbove`). Raw units and enum names are not shown.
- Only error messages that start with `Invalid ` reach the person, so write them as complete, actionable sentences.

## Motion
- Motion explains a change (a tab indicator moving, a highlight following the pointer). It is never needed to understand state: every moving control also shows its state statically (checked radio, selected style).
- Animations are interruptible. Starting a new one continues from the current position.
- `prefers-reduced-motion`: transitions are removed and indicators jump to the target.
- Pointer highlights are off for touch input and reduced motion.

## Glass material
- Only the outermost panel of a nested group blurs.
- Without `backdrop-filter`, with `prefers-reduced-transparency`, or in `forced-colors`, panels fall back to a solid fill with a visible edge.
- Text on glass must keep WCAG 2.2 AA contrast; `glass-contrast.test.mjs` checks the theme tokens.

## Keyboard and assistive technology
- Every control is reachable and operable by keyboard. Segmented controls are radio groups (arrow keys, Home, End) and keep their exact radio names.
- Focus is always visible; a visual effect must not hide it.
- Copy actions announce the result politely (`LiquidCopy`).

## Testing a control
1. Unit test the pure logic (geometry, formatting, conversion).
2. Add the component to `jsx-imports.test.mjs` coverage by importing it normally: the guard fails on a JSX tag without an import.
3. Add a browser assertion for the visible behaviour (the browser suite runs in CI, `deployment-smoke`).
4. Run `node --check tests/browser.spec.mjs` after editing it.

## Not built yet
Hold or slide to confirm, split confirm, liquid search, stepper, OTP input, rating, save and download progress, dynamic-island style status. No frame-rate or Web Vitals measurements exist yet; do not quote performance numbers until they do.
