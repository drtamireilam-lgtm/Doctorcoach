# Technique Intelligence 12.0 — hybrid motion review (LAB)

The raw pose ascent detector and v11 continuous-wrist detector remain separate and unchanged in their public outputs. The new review combines overlapping, same-side body candidates without summing methods. Additional sparse-wrist candidates require observed start/upper/lowering anchors and continuous core observations; missing wrists are not interpolated. Raw-only groups and core-only observations require a separately tracked, eligible bar reversal for inclusion in the supported review count. A bar match requires a full local scan, overlapping ascent, upper anchor within 0.5 s and lowering within 0.9 s where observed. Ambiguous pairs and groups, timing conflicts and unmatched bars are shown separately. These are approximate image measurements, not verified repetitions, official judging, physical velocity or automatic load recommendations.

## Development benchmark

MyDeadlift Dataset v1 (Conanta & Virginia, 2026), DOI 10.17632/w5prmmxyt9.1, CC BY 4.0; 191 published single-repetition clips, sampled at 5 Hz with the existing pose model. No measured bar input for the whole corpus. See `docs/deadlift-hybrid-audit-12-0.json` in the judge project for the full breakdown.

| Split | Clips | Raw exactly one | v11 exactly one | Inclusive v12 groups exactly one | Supported v12 exactly one |
|---|---:|---:|---:|---:|---:|
| All | 191 | 46 | 105 | 115 | 107 |
| Published training | 131 | 33 | 74 | 81 | 75 |
| Published testing | 60 | 13 | 31 | 34 | 32 |

Inclusive grouping gained 11 and lost 1 relative to v11; 1 clip had unresolved overlap and 14 had body-method timing disagreements. None of the body approaches produced multiple candidates in these single-repetition clips. Inclusive grouping also generated candidates in 55/150 wrong-lift bodyweight squat controls (173 candidates); requiring support reduced this to 3/150 (9 candidates), versus v11 2/150. Neither produced supported candidates on 16 competition bench controls. These controls are confounders, not a representative specificity estimate. Initial grouping rules were frozen before evaluating the published testing split; raw-only gating was tightened after preliminary aggregate/control findings. Hence all results are developmental, not independent held-out validation.

## Separate image bar pilot

Eight selected development clips were manually seeded at approximate visible plate centers and tracked on actual decoded 30 fps images (180×320). 503/633 tracked frames were eligible; 3 complete scan timelines, 5 incomplete (withheld), 2 body/bar matched clips, one recovered body-core candidate missed by the raw, v11 and sparse wrist methods, and one full-scan unmatched bar. This is not independently annotated or calibrated, nor a representative sample. No raw source media, landmark traces, user data or trainee recordings are committed. The extraction script specifies seed locations for reproducibility. The bar is an image-plane proxy, not verified physical position or identity; multiple candidates and ambiguous matching abstain.

## Scope

Isolated LAB only. No production deployment, production settings, user records or automatic training-load adjustment. No video catalog deletion or modification. Remaining priority: robust separately tracked bar across occlusions and framing changes, independent human timing/identity annotations, broader multi-repetition validation.

## Local release gate

174 judge tests and 2,285 application tests passed (2,459 total), including byte-for-byte regression for all 185 V93 video/poster pairs. Typecheck and isolated standalone build/configuration passed. Mobile browser smoke on squat, bench and deadlift engineering fixtures passed, including hybrid export/no-bar gating and Hebrew/English switching; separate additional deadlift clip passed. No browser errors or external requests during those local video tests. These fixtures test behavior, not independent accuracy. Bench timing fixture still has unmatched events, as before.
