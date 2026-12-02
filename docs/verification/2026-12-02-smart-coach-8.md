# Smart Coach 8.0 — unified trainer dashboard

Base: Smart Progress 6.1 (dd2b2eebeb6564ecde26dae744b90e412cc8890d).
Implement the approved dashboard design on the existing coach/clinic surfaces, without replacing the physician's medical home.

- Shared responsive dashboard for the clinic coach home, authorized program authors in My trainees, and licensed external coach workspaces. Existing physician home, team tabs, detailed training decision evidence, archive/restore, invitations, billing, appointments and full trainee file remain available.
- Status tiles, search and filters, weekly saved workout counts, actual coverage, explicit unknown status, up to 20 visible cards per page, click-through trainee preview (overview, reviewed resistance exercise list, program and unread-message summary), existing full file/program/messages/performance/check-in/video routes. Desktop comparison panel, compact mobile cards, keyboard-accessible controls, Hebrew and English.
- Reuse previously authorized roster and activity projections; intersect by ID, do not leak unassigned decision rows or use stale trends after a failed page or scope change. Decision reads use existing scoped endpoint and pagination (up to ten pages/500 authorized response rows; explicit coverage when limited). A denied page hides the board data. No program changes or messages sent by this dashboard.
- Weekly goal comparison displayed only where an explicit saved personal goal exists and full comparable workout sharing is enabled, with final scope recheck. No invented target based on profile preferences or numbered program slots; external workspace has no comparable per-workspace weekly goal, so reports recorded workouts and activity coverage only. Home roster limit of 100 is identified; full roster available under My trainees.
- Existing medical data and independent coach boundaries remain intact.

Verification:
- TypeScript pass.
- Focused domain, UI, staff, assignment and multicoach regressions: 56/56 pass (10 new tests).
- Full suite: 2509/2519 pass; identical 10 baseline failures (nine import upload test fixture useRef errors and one workout-stack migration assertion). No new failures.
- Isolated standalone build/static configuration and built Worker HTTP smoke pass, synthetic data only.
- Synthetic browser acceptance added to existing CI for HE/EN 320/390/768/1440, multi-page roster, click-through preview, weekly goals, search, filters and denied refresh. Existing staff shortcut browser fixture also exercises the new authorized team surface. Local Chromium launch blocked because /usr/lib/chromium/chromium is missing; real browser visual QA remains pending.
- No production deployment.
