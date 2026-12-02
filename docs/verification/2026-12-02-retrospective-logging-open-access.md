# Retrospective logging — open to all signed-in users

Targeted fix based on main (748e9ff691faebe13788867f0d9e2cc755293ec6), independent of the Smart Training draft stack.

## Behavior
- Retrospective workout creation, draft saving and correction of the user's own completed records no longer require a current training entitlement, paid subscription, assigned program, completed training intake or medical clearance to begin a new workout. Historical records are facts, not permission to train.
- Sign-in, ownership checks, existing privacy/health-data consent and commit-time consent guard remain. A revoked consent leaves existing drafts/records intact and prevents new writes.
- A new record is free-form unless the user explicitly selects an existing plan. A program-linked record still requires the exact currently authorized program, current owner and assignment scope, and unchanged prescription at write time. No subscription is needed to cite an existing personal plan. Historical edits use the original owned snapshot, not the current coach/program.
- No changes to plan/entitlement, medical hold, active workout status, data sharing or other training permissions. All historical records remain completed records with truthful performed dates, existing duplicate checks, optimistic concurrency and audit revisions.
- The existing entry is moved above the muscle map in My Program; the Progress entry remains. Even the medical-hold plan screen offers retrospective logging, clearly distinguishing it from starting exercise. The editor explains that a subscription/active plan is unnecessary, and identifies missing data consents instead of generic training-access errors, in Hebrew and English.
- No migration or release-gate modification.

## Validation
- Focused tests: 77/77, including seven new domain cases (no training-access row, expired membership with own plan, medical hold/incomplete intake, consent withdrawal, clinic revocation, commit-time revocation, external workspace expiry/revocation).
- Full main-based test suite: 2,292/2,292 passed, zero failures.
- TypeScript, isolated standalone build and static isolated configuration guard passed.
- Built Worker/D1/R2 HTTP runtime smoke passed with disposable data. New route assertions exercise signed-in GET/draft PUT/POST/PATCH with no assigned program and no membership; active start remained forbidden and other-account records remained isolated. No live records or external providers.
- Responsive browser test fixture now runs with an expired subscription; the local executable could not launch because the installed Chromium wrapper's binary was absent. The existing workout-experience CI is triggered by the feature branch name; no local browser pass is claimed.
- Production gate remains fail-closed: current verified production source/evidence, backup/restore, credentials and live acceptance are not verified for this candidate. No live deployment performed.
