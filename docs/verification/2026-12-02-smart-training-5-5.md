# Smart Training 5.5 — coach decision board

Stacked on Smart Training 5.4 (draft PR #124). Read-only. No deployment, changes to assignments, new persistence tables, messaging or external accounts.

## Decision rule and UX

- Clinic staff with existing program authorization and active independent coach workspace owners get a bilingual, responsive decision board. It displays the current assigned version's main strength exercises by distinct occurrence, training day and side. It does not mix self-training, old assignments, another workspace, preparation/stretch or cardio into resistance trend decisions.
- Red (decline) and orange (plateau): reuse 5.4's conservative four-workout, 14–60 day repeated-hard-effort/shortfall rule, with the latest performed date within 21 days. Red first, then orange.
- Green (progressing): three consecutive compatible completed sessions on distinct days spanning at least seven days, within the 60-day window and latest within 21 days, with reps met and actual canonical RPE at or below target + 0.5. Every corresponding set transition is non-worsening across load, reps and reported effort, at least one improves.
- Blue (stable): same comparable three-session criteria, identical load/reps/canonical effort per set. No inference of readiness or safety.
- Grey (no conclusion): unavailable, unsupported, stale, mixed, insufficient or incompatible data; no false reassurances or extrapolated e1RM. Changes in dose, incomplete sets, reported pain/missing pre/post pain reports, ambiguous chronology and conflicting load/rep/effort tradeoffs do not support a positive classification. No numeric prescription or automatic update.
- One card per trainee ranked by most review-worthy exercise (decline, plateau, unknown, progressing, stable). Filter counts may overlap because trainees can have multiple trends. Search/count/filter by page (up to 50), open all exercises/reasons and dated comparison data as needed; direct existing trainee-file navigation. Explicit no-data/loading/error states, no retained results while refreshing or after failures. Text and color indicators, Hebrew RTL and English LTR.
- Coach view never inspects cardio item details to derive decisions. Only minimal derived strength evidence (no session IDs, pain/readiness scores, medical details, program notes, raw session records or actions) is returned.

## Access and bounded work

- Dedicated authenticated GET query on existing care/team and coach-workspaces routes, private/no-store. Clinic query requires existing program-author role and current care connection and health/team consents. External query requires exact workspace owner, active membership, license and consents; only the workspace's successfully audited, currently assigned program. The current authorized roster and exact active plan projection are re-read after computation; a changed snapshot is rejected.
- Roster is server-scoped, no caller-supplied arbitrary client IDs. Max 50 roster rows per page; histories read in groups of five in one bounded query each; max 50 completed records per client over the review window (51st sentinel yields grey rather than ignoring potentially important history). No loading of full patient bundles. Clinic scope never exposes external program records.
- No mutation endpoints, no new storage, no automatic program approval or diagnosis. Existing care and workspace progress pages remain unchanged apart from the new navigation entry.

## Verification

- 13 new trend, permission, pagination, persistence and race tests passed. 142 focused Smart Training, care and workspace regressions passed.
- Full suite: 2,479/2,489 passed; same ten pre-existing failures as 5.4 (nine import-upload fixture failures and one migration assertion); no new failures.
- Synthetic SQLite stress fixture: 50 active/consented external trainees, 50 audited assignments, 200 recorded workouts, 50 correct plateau statuses, no per-client bundle reads, at most 13 queries. Separate 52-client clinic roster verified pagination and distinct IDs.
- Typecheck, isolated standalone build and static config guard passed.
- Synthetic component comparison at 320, 390, 430, 768, 1280 CSS px in both languages: all ten passed, all five statuses/priority, filtering/search, evidence expansion, file navigation, pagination, intersection with current roster, stale-data clearing after denied refresh, no horizontal overflow, no write/external/browser errors.
- Local built Worker and disposable D1/R2, Chromium iPhone 13 touch-emulated viewport in Hebrew and English: real clinic assignment and five completed workouts, plateau in the clinic board, evidence expansion and progress navigation; trainee request forbidden and another coach isolated. Separate external workspace with licensed owner, real invite and assignment, four completed target-effort workouts, stable result on external board, evidence and file navigation. Clinic board does not expose the external-history program; other coach denied. Both plan/history snapshots unchanged, no browser/transport/external requests. Physical device, live accounts, production and clinical validity not tested.

Commands (from standalone):
```sh
node --experimental-strip-types --test tests/smart-training-5-5.test.mjs
pnpm run typecheck
DC_ISOLATED_STAGING_BUILD=true pnpm run build:standalone
node standalone/scripts/check-isolated-staging.mjs dist/server/wrangler.json
DC_CHROMIUM=/path/to/chromium node --experimental-strip-types scripts/coach-training-decisions-browser.mjs
DC_PILOT_DECISIONS=1 DC_PILOT_DELOAD=1 DC_PILOT_HIGH_REPS=1 DC_PILOT_WORKOUT_ONLY=1 DC_PILOT_MOBILE_TOUCH=1 DC_CHROMIUM=/path/to/chromium node --experimental-strip-types standalone/scripts/pilot-acceptance.mjs
```
