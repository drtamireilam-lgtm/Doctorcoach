# Smart Training 5.3 — between-workout opening load

Stacked on Smart Training 5.2 (PR 122, c0b7ab5e6761e71f3c26c49f43071978d3f895dc). Retains the existing exercise/day/assignment identity, set editor, autosave, manual-decimal selection, 5.2 stale-next-load handling and authorization. No migration, live data change, or deployment.

## Policy
- Read-only first-working-set estimate from up to three most recent consecutive comparable completed workouts, within 60 days, before the current workout started. Uses actual performed date/time (including retrospective dates), not data-entry order. Identical exercise occurrence, day, program, plan mode, side, load basis/unit, volume prescription, target effort, rest/tempo and prescribed load required. The newest incompatible, incomplete or painful record cannot be skipped in favor of an older successful one. Uncertain same-day ordering is withheld.
- Uses recorded opening load as the reference and all completed working sets as an effort gate; different actual loads across sets are allowed. Low-rep shortfall or excess effort in the newest workout can suggest a reduction. Increase requires at least two comparable workouts with easier reported effort and top target repetitions, comparable opening loads, and no declining comparison.
- Max change 2.5% from the most recent opening load, with directional rounding to four decimal places. Existing high-repetition same-count rule, no high-rep e1RM and no increase above 20 reps retained. Coached opening estimate stays inside a 5% envelope of the unchanged prescribed load; otherwise require coach review.
- Current pain or missing before-pain score, historical pre/post pain missing/nonzero, recorded during or followup pain and incompatible/missing effort/repetitions guard the estimate. Reported low energy (<=3) or high stress (>=8) uses the existing readiness flags; latest overall reported effort >=9 also prevents an increase. Readiness is optional, no report is explicitly missing. No clinical fatigue score or fitness-to-train claim.
- Clear bilingual active set card displays separate reference, change percentage, rationale, matching workouts, and explicit selection. Clicking applies an editable manual choice to the first set only through existing local draft/autosave, never completing the set or altering the stored plan. Manual/recorded input and recovered/conflicting drafts protected. The action overview shares the same opening engine and no longer mislabels a stale automatic successor as a current reference.

## Verification commands
```sh
cd apps/doctorcoach-standalone
node --experimental-strip-types --test tests/smart-training-5-3.test.mjs tests/workout-action-state.test.mjs tests/set-load.test.mjs tests/smart-training-5-1.test.mjs tests/smart-training-5-2.test.mjs tests/smart-workout-ui.test.mjs tests/set-line-completion.test.mjs
pnpm run typecheck
DC_ISOLATED_STAGING_BUILD=true pnpm run build:standalone
node standalone/scripts/check-isolated-staging.mjs dist/server/wrangler.json
DC_CHROMIUM=/path/to/chromium node --experimental-strip-types scripts/smart-training-browser.mjs
DC_CHROMIUM=/path/to/chromium DC_PILOT_OPENING_TREND=1 DC_PILOT_HIGH_REPS=1 DC_PILOT_WORKOUT_ONLY=1 DC_PILOT_MOBILE_TOUCH=1 node --experimental-strip-types standalone/scripts/pilot-acceptance.mjs
```
All exercise estimates are conservative product heuristics, not validated outcome predictions or medical clearance. No actual user data was used.

## Local results
- 84 focused tests passed, including 10 new historical-engine/SQLite tests, unchanged next-set calculation, stale-reference guard and actual SetLine completion handlers. Full suite: 2,456 / 2,466 passed; same ten known baseline failures (nine import error fixture mocks and one existing migration assertion) remain, no new failures.
- TypeScript, isolated build and static target check passed.
- Real Chromium component acceptance: all ten HE/EN width combinations (320, 390, 430, 768 and 1280px), with click-to-select opening estimate and no horizontal overflow, JS errors or external requests.
- Synthetic built Worker/D1/R2 iPhone-sized touch scenario: two actual saved preceding workouts at 60 kg × 15, RPE 6 / target 8; first set of the third workout initially remains 60 kg, the 61.5 kg estimate is explicitly selected and persisted with manual provenance, set remains unfinished, assigned plan remains 60 kg. Both languages verified. Existing next-set logic and 5.2 stale-refresh tests are preserved.
- Both full synthetic workout/touch journeys passed through saved history with no browser, transport or external-request errors. Existing unrelated synthetic medical-timeline SQL warning was still observed. Physical iPhone/Safari and actual hosted-account acceptance remain outstanding.
