# UI/UX audit

## Reference observations (13 Dec 2026)

Verified by looking at the pages, in the owner's Chrome (the sandbox cannot reach zerowing.in):
- PRISM (`/prism/#all`): nine micro-interactions (Liquid Copy, Hold to Delete, Slide to Pay, Voice Note, Elastic Volume, Share Bloom, Live Search, Cart Stepper, Theme Switch). Each card has a Play button, a Reset button, a code view, a `.html` download and a copy-prompt button. The page states vanilla JavaScript with Web Components, 2D SDF maths with smooth-minimum blending and spring physics. It states no licence for the download.
- OPTIC (`/optic/#all`): nine more (OTP Fusion, Liquid Tabs, and others up to Live Download). Clicking a tab in Liquid Tabs moved the lens to the chosen tab; the card text says the lens stretches with velocity while the outer housing bulges.
- Not verified: how fast and how smooth those motions are in flight. Screenshots taken after a click show only the settled state. Hold, drag and release behaviour was not exercised. The zip packages were not downloaded or read.

Proposed, not observed: the stretch-then-settle indicator in `LiquidTabs` follows the described behaviour using plain CSS and the Web Animations API. It does not use SDF or smooth-minimum rendering and copies no reference code.

## Application inventory
Single-page React app with a sidebar of pages (Portfolio, Paper orders, Orders, Live Trading, Trade Journal, Trading Terminal, Scanner, Market Watch, Option Chain, Strategies, Backtesting, Portfolio Research, Risk & Research, News, AI Workspace, AI Opportunities, Model Manager, ML Research, Automation, Connections, Cluster, Settings, Sandbox, System). Themes: Midnight, Graphite, Daylight, and Smoked glass. See `docs/UI-UX-PROGRESS.md` for per-bug status and `docs/DESIGN-SYSTEM.md` for components.

## Status against the brief
| Area | State |
| --- | --- |
| Tokens, Smoked glass theme, contrast test | Done in #74 |
| GlassSurface, LiquidTabs, LiquidCopy | Done in #78, used on 3 pages |
| Other reference interactions (hold to confirm, slide to confirm, split confirm, liquid search, stepper, OTP, rating, save, download progress, dynamic island) | Not built |
| SDF / smooth-minimum rendering | Not built |
| Redesign of the other ~22 pages | Not started beyond theme variables |
| Frame-rate, Web Vitals, responsive sweep at ten widths | Not measured |
