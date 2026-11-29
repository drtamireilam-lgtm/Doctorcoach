# Technique Intelligence 19.0 — intelligent rep recognition

## Implemented

Immutable 18.0 complete bar candidates and fixed-side 5 Hz continuous body-motion candidates are matched with timing and directional evidence. A mutually unique complete match counts once; disagreement is shown without changing the original bar count. For squat/bench, a gap-supported pose candidate requires observed descent and ascent fragments; deadlift requires observed ascending fragments. Both sides of exactly one internal automatic gap (at most 1.2 s) need observed matching-direction bar fragments plus same-side observed wrist movement. Opposing movement, manual/unknown restarts, multiple gaps, missing/ambiguous body observations, and shared fragment claims block the combined candidate. An unmatched body candidate with no bar observations is reported separately; contradictory or incomplete evidence is unresolved. Gap-supported pose times are not unobserved bar phase times. No velocity is assigned to a gap-supported or pose-only row. Same-video local model only; the synthetic example is separately labelled. No independent identity, depth, lockout, contact or competition ruling.

## Controlled synthetic evaluation

Three known generated cycles per trace; bar data generated at 30 Hz, body observations at 5 Hz. One preselected artificial gap (0.2, 0.4 or 0.6 s) at various offsets during the second rep. The same trace was reused across multiple masks; this is an engineering check, not independent athlete accuracy or real model inference.

| Lift | Masked cases | Complete bar candidates (18.0) | Additional gap-supported candidates (19.0) | Total evidence candidates / 3 per case |
|---|---:|---:|---:|---:|
| Squat | 18 | 36 | 9 | 45 / 54 |
| Bench | 18 | 36 | 9 | 45 / 54 |
| Deadlift | 15 | 30 | 3 | 33 / 45 |
| Total | 51 | 102 | 21 | 123 / 153 |

In 21 of 51 controlled occlusions, all three generated repetitions are represented with bar evidence, vs zero of 51 with the strict complete-bar count alone. No case exceeded three candidates. When pose observations were removed, all 51 cases preserved the bar count and withheld gap support. Remaining 30 occlusions are deliberately unresolved, not extrapolated.

## Real footage regression

Replayed the same four public clips from [17.0](2026-11-29-technique-intelligence-17-0.md) and [18.0](2026-11-29-technique-intelligence-18-0.md), using decoded frames and the same manually selected seeds. The continuous-bar counts were unchanged: landscape squat 1, bench 1, deadlift 2, portrait squat 0. No gap-supported count was added without real model observations. No pose runtime/model was available in the local execution environment; real bar–pose fusion accuracy is therefore unverified. This is not a new independent validation dataset.

Aggregate-only audit: `docs/rep-fusion-engineering-19-0.json` under Judge. Reproduce with `node scripts/audit-rep-fusion.mjs development-dir development-reference.json portrait-dir portrait-reference.json output.json` using the local v17 inputs. No source footage, raw labels or personal records committed.

## Verification
Regression tests cover all three lifts, timing match and no double-counting, missing/ambiguous pose, manual and unknown restarts, long and multiple interruptions, missing/opposing wrist evidence, stationary bar, pose-only separation, invalid timing, and source isolation. Bilingual UI and demo/reset tests plus a sixth mobile browser smoke are included. Remote CI results are recorded on the PR.
