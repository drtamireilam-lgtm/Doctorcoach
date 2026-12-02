# DoctorCoach Powerlifting Judge — IPF validation stage v2
2026-12-02 | LAB research only; no automatic judging or production rollout.

## Competition records vs footage
The previously indexed 100 time-stamped attempts were cross-matched by event, athlete, sex, class where available, exercise, attempt number, and exact absolute kg against signed attempt records from [OpenIPF](https://www.openipf.org/). Every one was recorded as made; this is a selection-biased index. Add 30 genuinely missed attempts, 10 per lift, retaining existing athlete-group development/holdout splits (73/57 records, 62 groups). Two missed cases have explicit timestamps from the [Sheffield 2025 jury overturn index](https://powerliftiq.com/meets/ipf-2025-01-26-sheffield-powerlifting-championships?view=watch): Bavoil SQ3 216.5 kg at 4770s and Muluh DL3 267.5 kg at 16950s. Signed results independently agree with the final no-lift. Other 28 missed attempts have no verified video timestamp; broadcast candidate links are not clips.

| Lift | Made | Missed | Primary IPF confirmed | Timestamp indexed |
|---|---:|---:|---:|---:|
| Squat | 34 | 10 | 37 | 35 |
| Bench | 33 | 10 | 38 | 33 |
| Deadlift | 33 | 10 | 38 | 34 |
| Total | 100 | 30 | 113 | 102 |

113 attempt results (89 made, 24 missed) agree with primary published IPF sheets: official 2024 and 2025 World Classic (PDF), Sheffield 2024 (XLSX), 2025 World Bench and 2025 Masters (PDF). The primary verification compared actual attempt position and kg, using strike-through PDF graphics for missed attempts, and signed XLSX weights. Known name variants/truncated PDF name fields were matched individually. Per-row source, page, and result are in fixtures/ipf-attempt-index-v2.json. The other 17 rows have signed secondary records, not labeled as independently primary-verified. No individual referee lights or technical-fault cause inferred from final results; timestamp is not verification of video contents.

No IPF broadcast video bytes corresponding to these 130 records were obtained in this stage. No algorithm predictions, matched video accuracy, or model training are claimed. Use recorded result as a reference only after the local authorized clip has been checked for the exact attempt and a separate judging prediction is available. The intake audit rejects duplicates, sign conflicts, invented timestamps, source-less primary labels, metadata that asserts a video analysis, and group leakage.

## Actual video processing
Eight downloadable public-domain or Creative Commons source videos from Wikimedia Commons, 28 manually selected exercise-containing windows (22 non-IPF competition montage clips, 1 bench competition of unverified federation, 5 training/control clips including rack pull/bodyweight squat). These are not 28 independently verified complete attempts. Some contain cuts, multiple people, cropped joints, or incomplete lifts. Sources, attribution, intervals and exact results in fixtures/ipf-validation-stage-v2.json. All 28 windows entered pinned MediaPipe (5 Hz), validated pose trace, and existing motion detector; 808 frame samples, 8 candidate cycles/ascents, 0 confirmed reversals. Coverage 51.61% of sampled frames by selected-side geometry: 50.30% squat, 44.01% bench, 63.71% deadlift. Eight candidate sequences are not judging results. No official matched pair. The difficult competition montage windows had substantially lower coverage than controls.

## Fixed-region experiment
Optional manually selected static ROI in the offline extractor only; remaps image coordinates back to original frame, masks outside-crop predictions, keeps multiple-person ambiguity logic. Seven visually selected windows were tested in pairs (176 samples each) with full-frame vs ROI, no labels, no threshold tuning. Ambiguous samples 26 to 0, but overall relevant coverage unchanged (32.95% each); two clips improved, five worsened, no complete candidate in either method. Cropping sometimes clips limbs or reduces confidence, so it is not a default and is not included in the application UI. This is a research option, not identity verification.

## Reproduction
- From this folder: `node scripts/audit-labeled-dataset.mjs fixtures/ipf-attempt-index-v2.json`.
- Download authorized public source files from the manifest URLs and cut declared intervals. Use `scripts/batch-pose.py` on a manifest with exact local clip paths, lift, group, split, and optional start/duration/roi (L,T,R,B fractions). Model must match pinned SHA-256. Run `node scripts/evaluate-competition.mjs <local manifest> report.json`.
- Raw media, result-page downloads and poses are not checked into Git. No model training.
- Next gate: exact identity/time alignment for actual competition footage with permission, independent technical annotations, held-out athletes, true pass/fail/abstention and confusion matrix. Keep production unchanged.
