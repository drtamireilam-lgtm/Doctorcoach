# Technique Intelligence 11.0 — deadlift ascent/reversal optimization

## Approach
The previous detector needs stable observed starting and terminal pairs, adequate combined knee/hip excursion and relative hip travel. The new **separate** detector searches bounded same-side continuous observations for an ascent followed by measured lowering rather than requiring those stable pairs. Shoulder and wrist vertical image positions relative to ankle and hip/knee angle excursions supply separate observed signals. No interpolated missing frames or side switches; wrist loss splits the run. The method uses a bounded observed start, highest projected shoulder region and later observed lower band, and can identify multiple non-overlapping cycles (never assumes a recording contains one). Anchor values and raw hip/knee angle estimates are available for human review. It does not prove the real start, actual anatomical/competition lockout, full return to floor, physical bar velocity, technique quality or identity.

Development used only the 131 published training clips and existing non-deadlift controls for the new decision rules. Frozen thresholds include >=0.075 normalized image shoulder ascent, >=35° hip and >=8° knee excursion, >=0.055 wrist rise with wrist near/below hip; observed lowering requires shoulder return >=max(0.055,55% of ascent), hip decrease >=25°, wrist drop >=0.04 and >=0.35 s observed ascent and lowering. Bound phases to 8 s; same-side core geometry and visible wrist required throughout. Unconfirmed ascent is exported separately, never counted. The model itself was not trained or tuned; no parameter changes after evaluating the published test split.

## Published count comparison
MyDeadlift Dataset v1, Conanta & Virginia, 2026, DOI 10.17632/w5prmmxyt9.1, CC BY 4.0. All 191 clips known from source to contain one repetition, same pinned model and 5 Hz traces as stage 10.0. No event timestamp labels; these are exact-one candidate counts, not accuracy of legal repetitions, timing, sensitivity/specificity or clinical classification. Prior 10.0 already reported both splits; not a new untouched blinded holdout.

| Subset | N | Raw exactly one | Alternative exactly one | Alternative zero | Alternative multiple |
|---|---:|---:|---:|---:|---:|
| All | 191 | 46 (24.1%) | 105 (55.0%) | 86 | 0 |
| Development training | 131 | 33 (25.2%) | 74 (56.5%) | 57 | 0 |
| Published testing | 60 | 13 (21.7%) | 31 (51.7%) | 29 | 0 |
| Source GB | 83 | 28 | 40 | 43 | 0 |
| Source LLK | 54 | 16 | 36 | 18 | 0 |
| Source PB | 54 | 2 | 29 | 25 | 0 |

Across all clips, 68 previously missed recordings gained an exact-one candidate and 9 formerly exact counts became zero, net +59 (30.9 percentage points). The methods have different definitions, so do not add their counts or assume new candidate is more accurate in time. Wrong-exercise stress test intentionally passed 150 prior bodyweight squat recordings and 16 bench windows to the detector; 2 squat recordings produced 8 candidates, no bench window produced one. These controls were used during development and are not representative negative deadlift-specific clips. Poor coverage or unconfirmed return remains withheld, and no independent actual bar/anchor validation is claimed. Audit aggregate only, no video or landmarks committed.

## LAB integration
Separate deadlift-only 11.0 table after full local pose scan, showing raw/alternative/unconfirmed candidate counts, wrist observability, observed start/upper/lowering anchors, hip/knee endpoints and projected wrist movement. When a separate complete manually tracked bar scan exists, one-to-one upper-time agreement within 0.35 s is displayed; otherwise no bar comparison. Wrist movement is not bar tracking. Compare to a human timing reference independently without changing the raw 10.0 dual-reviewer method. Existing 6.0/7.0 exports and Smart Training/profile/feedback do not consume this new method, preserving previous behavior. Benchmark limitation visible; no automatic load recommendation, program modification, user data or production change.

## Verification
- Judge 168/168 (+5 new), app 2285/2285, total 2453; final typecheck, isolated build, asset presence and static isolation passed. Existing V93 185-video inventory regression passed.
- Chromium mobile engineering smoke tested real public squat/bench/deadlift development videos, independent method timing comparison against synthetic labels and no cross-lift display. Original deadlift demo yielded one raw and one new candidate. Separate selected development deadlift clip (GB_S02_R29, transcoded locally to WebM) showed raw=0, reversal=1, unconfirmed=0, no JS errors or external requests. This selected demonstration is not independent validation. Bar comparison used synthetic full-scan fixtures only, not an independently calibrated physical bar measurement.
- Signed-in disposable Worker/D1 Hebrew and English mobile pilots passed prior Smart Training, movement profile, and 9.0 synthetic messaging flow with exact saved workout and program unchanged. Physical iOS/Safari and independently annotated actual timing remain unverified.
