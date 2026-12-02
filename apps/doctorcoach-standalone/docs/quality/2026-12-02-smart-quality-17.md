# DoctorCoach Smart Quality 17.0 — local candidate acceptance

Date: 2026-12-02. Scope: stacked Smart Sync 16.0 candidate, synthetic local accounts and disposable local databases only. No production/LAB deployment, merge, live account or real Google Calendar/email action.

## What changed

- Repaired nine importer regression fixtures which had outdated React hook mocks; assertions still exercise the real upload handler. English PDF errors now give actionable translated guidance or a safe generic fallback.
- Completed the pre-0061 migration preservation test through every current migration (0073), including integrity and foreign-key checks.
- Deferred heavy secondary workspaces; the shell, home and lightweight workout launcher remain eager. Secondary load failures leave navigation available. Onboarding remains mounted after opening; active workouts are preloaded while connected.
- Fixed a real D1 medical timeline error discovered in Android emulation: bounded materialized event groups retain one authorized snapshot and global ordering without exceeding D1's compound-select limit. Added SQLite boundary and real built D1 HTTP regressions.
- Added a candidate CI gate for root tests/build, standalone suite/build, initial JavaScript size budget, synthetic runtime HTTP, Android Chromium touch and iPhone WebKit emulation, Hebrew and English, and real Chromium IndexedDB offline synchronization.

## Locally verified

| Check | Result |
|---|---|
| Standalone test suite | 2,608 passed, 0 failed |
| TypeScript, standalone build | PASS |
| Foundation npm test and build | PASS |
| Built Worker runtime smoke | PASS, including actual onboarding consent/completion, scoped D1 medical timeline owner/clinician and coach denial |
| Initial static home JavaScript graph | 4,680,659 to 1,797,452 raw bytes (~61.6% reduction); 1,136,346 to 470,298 gzip bytes (~58.6% reduction) |
| Real Chromium + IndexedDB Smart Sync | Hebrew and English PASS; two offline sets, close/reopen, exact replay, lost-response deduplication, CAS, logout isolation |
| Chromium onboarding fixture | Hebrew and English; 320, 390, 1440px; light and dark (12 cases); PASS |
| Android touch emulation | Pixel 7 / Chromium, Hebrew and English, workout and touch sliders; final run PASS after the D1 timeline fix, with no browser JS errors or external requests |

The bundle metric is the static transitive JavaScript entry graph, not a real-world latency, CSS, media size, or total page transfer guarantee. Browser tests use fictional identities and not a physical Android handset. Playwright's browser CDN returned 403 in this local environment; Chromium was available through a temporary package installation outside the repository. WebKit and physical iPhone/Android acceptance are still required. The dedicated CI workflow has not yet executed remotely.

## Release gate (not approved for live publication)

- [ ] Push candidate branch only after authorization; record exact tree/commit.
- [ ] Candidate CI all green, including mobile Chromium/WebKit matrix.
- [ ] Physically verify iPhone Safari/PWA + Android Chrome/PWA, including offline/reconnect, RTL/LTR, dark/light, auth and import.
- [ ] Verify exact LAB source, authentication and schema/migration plan, backups and rollback readiness with no live patient data involved in tests.
- [ ] Obtain explicit release approval before any live deployment or merge.
