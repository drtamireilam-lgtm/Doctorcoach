# Smart Training 5.4 — exercise-level progression review

Stacked on Smart Training 5.3 (draft PR #123). No deployment, live account, clinical validation, plan mutation or new background job.

## Decision rule

- A read-only, deterministic advisory for self/coached main resistance exercises with unambiguous external total load and valid recorded canonical RPE.
- Four most recent consecutive comparable completed workouts on distinct performed dates, with 14–60 days from earliest to latest and no more than 21 days since the latest. No skipping intervening incompatible same-day-program workouts to recover a positive signal.
- Compare exact occurrence, program, workout day, side, prescription, load basis/unit, rep targets, per-set effort, rest and tempo. Retrospective program workouts use performed date/time, not entry date. Unsupported/ambiguous/missing data, free retrospectives, missing pre/post pain reports, reported pain, and incomplete sets suppress the advisory.
- For each of the latest three, at least half the corresponding working sets must be above target RPE by more than 0.5 or below planned minimum reps. No signal for ordinary maintenance, easy sessions, any improved corresponding set, or load/repetition trade-offs. Fixed-count high-repetition sets are compared directly; no estimated 1RM or conversion.
- Repeated worsening across the two latest transitions signals decline; equal recorded load and reps without improvement in effort signals plateau. These are conservative product heuristics, not a diagnosis or proof of physiological fatigue.
- The compact Hebrew/English advisory is shown before the first working set of the current exercise and on the saved workout feedback when applicable. Expanding evidence shows four dated records, actual load range, total reps, mean RPE/RIR and hard-set counts. It suggests discussing a lighter week and reassessment with the coach; no automatic reductions, changes to workout permissions or plan/assignment writes. Existing opening/next-set estimate logic remains intact.

## Verification

- 10 new deterministic and disposable SQLite persistence tests passed; 95 focused Smart Training, set-line, action-state and post-workout regressions passed.
- Full test suite: 2,466/2,476 passed; same ten pre-existing failures as the 5.3 baseline (nine import-upload fixture failures and one workout-stack migration assertion), no additional failures. No unrelated fixes.
- Typecheck and isolated standalone build passed; static configuration guard passed (does not verify remote resource ownership/secrets/approval).
- Bilingual synthetic component browser matrix (320, 390, 430, 768, 1280 CSS px): ten combinations checked, including expanded evidence, RIR display, no mutation and no horizontal overflow.
- Actual built Worker with disposable D1/R2: synthetic coached program, four prior completed high-repetition workouts created through real handlers and assigned local fixture performed dates. Both Hebrew and English at Chromium iPhone 13 emulated touch viewport showed the advisory before set 1 and after finishing the fifth workout. Opened evidence, checked four rows, unchanged plan and unfinished set, no training/program mutations from opening the advisory, persisted final performance. No browser errors, transport errors or external requests. Not physical iOS, production, or medical validation.

Reproduce from the standalone app:
```sh
node --experimental-strip-types --test tests/smart-training-5-4.test.mjs
pnpm run typecheck
DC_ISOLATED_STAGING_BUILD=true pnpm run build:standalone
node standalone/scripts/check-isolated-staging.mjs dist/server/wrangler.json
DC_CHROMIUM=/path/to/chromium node --experimental-strip-types scripts/smart-training-browser.mjs
DC_PILOT_DELOAD=1 DC_PILOT_HIGH_REPS=1 DC_PILOT_WORKOUT_ONLY=1 DC_PILOT_MOBILE_TOUCH=1 DC_CHROMIUM=/path/to/chromium node --experimental-strip-types standalone/scripts/pilot-acceptance.mjs
```
