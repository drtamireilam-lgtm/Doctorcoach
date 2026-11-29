# Smart Training 5.1 — high-rep effort branch (LAB)

Base: 57c8215e8f8ea587cf52e81da9c9e7a6e022e316. No schema changes, migrations, or production changes.

## Model decisions
- 1–10 recorded repetitions: preserve the established RIR-adjusted Epley heuristic and 5% limit. No claim of measured 1RM or newly validated accuracy.
- 11–20 equal repetitions in both adjacent sets: conservative reported-effort rule, change at most 2.5% (deadband ±0.5 RPE, otherwise 1.25% per point). 21–35: same rule for reductions or holding, never an increase. No 1RM extrapolation or cross-rep-range conversion. RPE 6–10 (RIR 0–4), valid external total load, main exercise, and existing pain gates required.
- Three consecutive comparable sets with nonincreasing load and nondecreasing reported RPE, each with a strict deterioration in at least one, veto an increase. This is observed performance, not a physiological fatigue measurement.
- Opening load: high-rep history must have the same fixed rep prescription and compatible per-set targets; every easier set is required for an increase, any harder set can veto. Opening comparisons also check tempo, rest, and per-set rep ranges. No plan edits or automatic progression across programs.
- Manual loads and saved results remain authoritative. Equipment steps round toward the prior load; the continuous recommendation uses decimal math.

## Evidence and limitations
The effort rules are product heuristics for LAB evaluation, not validated equations. RIR self-report error varies with proximity to failure and exercise. See Hackett et al., J Strength Cond Res 2017, https://doi.org/10.1519/JSC.0000000000001683 and Steele et al., PeerJ 2017, https://pmc.ncbi.nlm.nih.gov/articles/PMC5712461/. Neither establishes the new numeric coefficients or validates prediction up to 35 reps. Independent prospective validation and physical-device acceptance remain outstanding.

Unit/regression: 2,273/2,273 passed. Includes boundary 10/11/20/21/35/36, same/mixed reps, target and actual effort, fatigue, pain, manual decimals, persistence, bilingual explanation and low-rep regressions. Typechecking passed. The browser acceptance uses synthetic local accounts and data only.

Browser reproduction after isolated build (`DC_ISOLATED_STAGING_BUILD=true npm run build:standalone`):

```sh
DC_PILOT_HIGH_REPS=1 DC_PILOT_WORKOUT_ONLY=1 DC_PILOT_MOBILE_TOUCH=1 DC_PILOT_LANGUAGE=he node --experimental-strip-types standalone/scripts/pilot-acceptance.mjs
DC_PILOT_HIGH_REPS=1 DC_PILOT_WORKOUT_ONLY=1 DC_PILOT_MOBILE_TOUCH=1 DC_PILOT_LANGUAGE=en node --experimental-strip-types standalone/scripts/pilot-acceptance.mjs
```

Both 390px touch-emulated Chromium journeys passed with real local Worker/D1 persistence: 60 kg × 15 at RPE 6, target 8 → 61.5 kg, no e1RM. Declining comparable loads 60/59/58 prevented a further increase, and manually entered 57.125 was preserved through completion, reload, re-login and history. Zero browser JavaScript errors or external requests. These are synthetic local tests, not physical iPhone or live training measurements.
