# UI audit and repair — QF-UI-001

Mode: audit-and-fix, with audit findings recorded before implementation. Scope: Portfolio no-account onboarding, shared navigation, form controls and readiness panel; existing React/Vite/CSS. Source baseline a87946cad5ca030efb34b4268ded1363a3243ec0, user screenshot 1762×832 image pixels, actual browser viewport unknown. No authenticated live-server browsing or production writes performed. No broad claim about every route. Existing API, order execution and permissions unchanged.

| ID | Severity | Evidence / before | Repair and acceptance |
|---|---|---|---|
| UI-001 | High | Screenshot: full-width onboarding card, inputs stop well before card right edge. Source: global form max-width 650px. | Responsive form/guide grid and compact two-column fields; desktop 16px inter-panel gap, top alignment within 1 CSS px. |
| UI-002 | Medium | Screenshot: paise labels but no field-level INR conversion. | Exact integer conversion feedback, explicit unit hints, unchanged payload. Regression 100000 → ₹1,000.00. |
| UI-003 | Medium | Screenshot: long scrolling sidebar; source entire sidebar overflow:auto including sign-out. | Nav-only scroll and persistent desktop footer; mobile expansion preserved. |
| UI-004 | Medium | Source: padding-driven control heights and repeated radius declarations, no minimum touch size. | Shared 44px control minimum, 8px radius; compare onboarding peers. |
| UI-005 | Medium | Screenshot: status content pushed down by long form; source generic readiness cards. | Compact form, service-specific state text and indicators; unknown stays unknown. |

Implementation files: PortfolioSetup.jsx, TerminalShell.jsx, TerminalOverview.jsx, main.jsx, style.css. Tests: extended existing Playwright real-deployment workflow with geometry, rupee hint and no-document-overflow checks at 1440, 1280, 1024, 768 and 390 CSS px, plus pre-existing paper fill/persistence/backtest/session regression. Tests are pending at commit time; inspect latest CI before reporting verified. Actual after screenshot and complete route-by-route uniformity audit are pending. Counts: five confirmed screenshot/source findings, five source-level fixes, zero claimed browser-verified at commit time. No deployment to user servers.
