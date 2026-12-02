# Smart Progress 6.0 — incremental audit and verification

Base: Smart Training 5.5 (3a58f629e214518b37dd5c7b1af3be383c57b15a).
Smart Training 5.6 is out of scope; the separate retrospective entitlement fix remains separate.

## Audit: retain existing features
- Progress dashboard: load, e1RM, records, 7/30/90-day comparisons, muscle-group working sets.
- Body measurement chart: historical metric and period comparisons.
- Training insights, existing weekly report, and progress topic navigation.
- No duplicate progress dashboard or measurement chart.

## New functionality
- Owner-only monthly report in the existing progress overview. Calendar month selection, current partial-month alignment, Israel performed dates including retrospective entries, actual completed workouts/working sets and external kg×reps with coverage. Missing loads are not zero; comparison deltas are withheld when coverage or days do not support them. A bounded query flags partial results rather than silently truncating.
- Actual reported RPE in the existing exercise chart, weighted by reported sets, with coverage and gaps; compatible free retrospective series are grouped, distinct tempo and load semantics retained. No automatic effort-to-strength claim.
- Private, local two-photo comparison in the existing body measurements topic; optional dates, preview, clear/replacement, file validation and object URL cleanup. No server upload, persistent storage, automated body scoring or external image service. Leaving the progress screen clears the selections.
- Hebrew/English labels, responsive layouts, regression and browser acceptance scripts.

## Verification (synthetic data)
- TypeScript: pass.
- Focused domain/UI/analytics regressions: 37/37 pass (12 newly introduced tests).
- Whole standalone test suite: 2491/2501 pass; same 10 known base failures (nine import-upload fixture useRef mock failures and one workout-stack migration assertion). No new failing tests.
- Isolated standalone build and static isolated-config check: pass.
- Built Worker/D1/R2 HTTP runtime smoke: pass, including unauthorized monthly request, corrected retrospective aggregation, no-store, invalid month, arbitrary client rejection and independent account isolation.
- Browser acceptance added to CI for bilingual 320–1440 px layouts, synthetic photo handling/no uploads and monthly navigation. Local execution blocked at Chromium launch: the system wrapper exists but /usr/lib/chromium/chromium is missing (exit 127). Not a visual QA pass.
- No production deployment or live user data accessed.
