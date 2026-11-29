# Technique Intelligence 20.0 — continuous motion recognition

## Implementation

The existing fixed-side pose continuity and image-angle measurements are reused. The new phase detector has 12° angular reversal hysteresis, minimum measured phase duration and excursion, and a separate projected-displacement condition. Squat requires knee and hip excursion; deadlift requires observed hip, knee and shoulder movement as well as lowering or a lower dwell; bench requires elbow and relative wrist movement. No merging across a missing/ambiguous pose, time discontinuity or side switch. Observed upper reversal or terminal hold is required; incomplete extensions are separate. Near-extremum arrival is the first observed sample within the 8° and 0.02-image-height band of the observed extremum; confirmation time is separate. The endpoint band was refined after first public development replay exposed near-stationary angular drift, so those clips are not held-out validation.

19.0 plateau detection remains selectable. The bilingual panel compares both body candidate counts without adding them. Fusion retains the same bar evidence and timing restrictions; a pose-supported gap cannot produce a bar trajectory or speed. Official judgment, identity, load, depth, contact and anatomical lockout are not inferred.

## Generated continuous cycles

Three known generated cycles per lift, no intervening stationary holds, measured-style body samples at 5 Hz and synthetic bar observations at 30 Hz. A terminal hold confirms the last cycle, with a simulated internal bar occlusion and a third completely hidden bar cycle.

| Lift | Body candidates, 19.0 → 20.0 | Fused candidates with bar evidence, 19.0 → 20.0 |
|---|---:|---:|
| Squat | 0 → 3 | 1 → 2 |
| Bench | 0 → 3 | 1 → 2 |
| Deadlift | 1 → 3 | 1 → 2 |
| Total | 1 → 9 | 3 → 6 |

Three pose-only cycles are not added to the fused count. Generated examples are engineering evidence only, not independent model accuracy.

## Actual same-recording model audit

Reused the exact public CC-licensed videos and manual seed coordinates documented in [17.0](2026-11-29-technique-intelligence-17-0.md) and approximate visual upper-end windows preselected for [18.0](2026-11-29-technique-intelligence-18-0.md). This time the pinned MediaPipe Lite task (SHA-256 `59929e1d1ee95287735ddd833b19cf4ac46d29bc7afddbbf6753c459690d574a`) was downloaded and verified, and **actual CPU inference** was run with MediaPipe Python 0.10.32 IMAGE mode at 5 Hz. Each transient extraction has the exact source SHA-256; the audit verifies the same bytes before 30 Hz bar decoding. The browser uses the same pinned model but its runtime was not measured in this native inference audit. No pose is injected into the app through import; the offline audit has same-file provenance.

179 pose samples, 165 eligible fixed-side observations. The bar tracker was unchanged and pose did not reseed or select the bar.

| Clip | Visually complete cycles / lower-start ascents | Body candidates 19.0 → 20.0 | Body upper-window matches 19.0 → 20.0 | Fused bar-evidence candidates 19.0 → 20.0 |
|---|---:|---:|---:|---:|
| Landscape squat | 2 | 0 → 0 | 0 → 0 | 1 → 1 |
| Bench | 1 | 1 → 1 | 1 → 1 | 1 → 1 |
| Deadlift | 2 | 2 → 2 | 2 → 2 | 2 → 2 |
| Portrait squat | 4 | 4 → 4 | 3 → 4 | 0 → 1 |
| Total | 9 | 7 → 7 | 6 → 7 | 4 → 5 |

The portrait clip has four observed body cycles, and one now qualifies as a gap-supported bar/pose candidate (three remain unresolved). All five fused candidates match approximate visual upper-end windows, up from four. The landscape squat still has insufficient uninterrupted fixed-side observations to count a full body cycle. This is improvement in descriptive development evidence, not proof of accuracy, complete recovery or federation judging. These four clips have no independent human reference or velocity sensor.

The aggregate-only results are in `docs/continuous-pose-public-development-20-0.json` under Judge. Reproduction:
1. Name the identical v17/v18 videos `landscape-squat.webm`, `landscape-bench.webm`, `landscape-deadlift.webm`, and `portrait-squat.webm` in a local input directory.
2. Verify the pinned task and install MediaPipe 0.10.32 in an isolated environment; run `python scripts/extract-published-pose.py INPUT POSES --fps 5 --workers 2` (new provenance-aware cache).
3. Run `node scripts/audit-continuous-pose-public.mjs INPUT POSES DEVELOPMENT_SEEDS PORTRAIT_SEEDS OUTPUT` using the existing private label files.
No recordings, individual landmarks, source hashes or raw positional labels are committed.

## Verification
255 regression tests and offline HTML build passed locally. Tests include continuous cycles, terminal closure, initial partial deadlift, missing/multi-person pose, fixed-side selection, geometry/angle contradiction, noisy terminal hold, same-video gating and fusion provenance. A seventh mobile smoke script checks method selection, comparison, local JSON export, withheld gap speed, bilingual display and reset; remote result is recorded in the PR.
