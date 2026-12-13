# UI/UX test report

Every result below was produced in this repository. Nothing here is claimed beyond what ran.

## Run on 13 Dec 2026 (branch `feature/glass-components`)

| Check | Result | How |
| --- | --- | --- |
| Unit tests (`npm test`) | pass, including tab geometry, copy helper, glass contrast and the JSX import guard | local, Node 22 |
| Production build (`npm run build`) | pass | local |
| Local page render, Portfolio and Trading Terminal, Midnight and Smoked glass themes | rendered with no page errors | headless Google Chrome via Playwright against a local Core with MySQL; chart candles were mocked fixtures |
| Browser regression suite (`tests/browser.spec.mjs`) | runs in CI only (needs the Docker deployment); see the PR checks | CI `deployment-smoke` |

## Evidence

Screenshots at 1440x900 in `docs/ui-evidence/`:
- `portfolio-before-midnight.png`, `portfolio-after-glass.png`
- `terminal-before-midnight.png`, `terminal-after-glass.png`

The after images use the Smoked glass theme and show the new Interval control. The company-name chart heading fix is in a separate PR, so those images still show the instrument key in the chart title.

## Not measured
- Animation smoothness (frame rate, dropped frames): not recorded. A still image cannot show it.
- Core Web Vitals (LCP, INP, CLS): not measured.
- Screen reader and manual keyboard sessions: not run. Keyboard behaviour of the new controls is covered only by the browser test in CI.
- Widths other than 1440 and the CI viewport checks (1024, 390).
