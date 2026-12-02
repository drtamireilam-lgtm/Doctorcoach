# Open squat calibration — research only

Source: Prashanth et al., *A Multi-View Raw Video Dataset of Seven Fitness Exercises with Good/Bad Form Labels*, Mendeley Data v3, 10.17632/kgbb3yn47p.3 (CC BY 4.0). https://data.mendeley.com/datasets/kgbb3yn47p/3

The public archive has 150 bodyweight-squat clips (25 pseudonymous source participants, three camera views, two general quality labels). These are **not IPF competition lifts**, weighted-squat depth annotations, or verified referee verdicts. No person identification is performed, no raw media/landmark traces are committed, and the research output is not used for production decisions.

## Reproduce
Extract only the squat MP4 files from the openly licensed archive (file naming is subject_XXX_squat_good/bad_front/side/diagonal). Install the pinned MediaPipe extractor dependencies plus scikit-learn and numpy. Use the same model .task digest as the existing Judge.

```sh
python scripts/prepare-squat-research.py /path/to/local/squat-clips --out research-prepared
python scripts/batch-pose.py research-prepared/manifest-clean.json --model /path/to/model.task --out research-run
node scripts/squat-research-features.mjs research-run/manifest-local.json features.json
python scripts/train-squat-research.py features.json --out research-model
node scripts/check-squat-research.mjs features.json research-model/research-model.json research-model/report.json
```

The preparation script computes SHA-256 for every source video. Across the 150 files, five groups have identical bytes. Three groups contain conflicting quality labels: exclude both copies. Two same-label duplicate groups retain one copy. Subjects linked by identical content are grouped before any train/test split. No development subject is newly moved into the holdout to fix a collision. This yields 142 retained clips in 23 groups, with five groups held out. Potential near-duplicate or source labeling issues beyond exact hashes remain unverified.

The feature script calls the existing app's `validatePoseTrace`, `analyzePoseMotion` and `simpleFemurAxis` directly. It aggregates image-projected joint angles, ranges and symmetry; no official depth score can be inferred from those joint centers. Single-person ambiguity, coverage and minimum usable-observations gates abstain rather than invent a result.

Training uses camera-specific L2 logistic regression fitted only on development data, group-aware 5-fold hyperparameter selection, and a fixed 0.60 confidence threshold. The held-out people are never used for fitting. Source quality labels may mean any form problem, not necessarily shallow depth. Results are general-form research metrics only. The Python coefficients are verified against JavaScript math on held-out features.

A separately downloaded CC BY YouTube-origin weighted-squat demonstration by FitnessScape was also processed (36 frames, 100% single-pose detection, 72.222% usable motion coverage, zero complete motion candidates): https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm. This unlabelled integration clip provides no IPF judging accuracy.

## Executed results (2026-12-01)

- Raw extraction: 150/150 squats processed; 22,285 frames; 16,736 frames with measured pose; 5,160 no pose, 244 low-confidence, 145 ambiguous. No extraction errors.
- Clean pool: 142 clips (112 development, 30 held-out); 121 have sufficient pose evidence, 21 withheld; 21,042 frames.
- Existing motion engine found at least one complete candidate in only 55/142 clips. In the 30 held-out squat clips, 14 had a candidate.
- The general quality classifier fitted three view-specific models. On the 26 usable held-out clips, 17 predictions agreed with source good/bad labels (65.4% raw accuracy, not IPF accuracy). Four holdout clips lacked sufficient evidence. At the prespecified confidence threshold, only 8/30 clips received a prediction; just 4/8 matched labels. **Not acceptable for production or white/red light.** Front, side and diagonal raw accuracies among usable cases were 6/9, 5/7 and 6/10 respectively. The projection-only femur threshold was only a generic comparison, not true depth ground truth.
- JS/Python numerical parity passed on all 26 held-out probabilities (max absolute error 5.56e-17). This confirms the trained model can be reproduced, not that it is clinically or competitively valid.
- Main bottlenecks: camera view, occlusion/blurring, high ambiguity/low confidence, inadequate candidate segmentation, and inconsistent source labels. A labeled, camera-calibrated weighted-squat dataset with actual hip-crease and knee-top labels is still necessary for official depth assessment.

## Experimental motion-candidate recovery

The original candidate engine was too strict for noisy gym videos. A separate research-only detector uses the same validated pose samples; it permits short gaps (≤0.61 seconds) without interpolating missing frames, requires same-side observed angular change and independent hip-height travel, and rejects spatial/scale jumps. Unlike the baseline it does not require a fixed stationary plateau. It does not establish a rep count or judge a lift.

Independent exercise-presence challenge: 30 held-out bodyweight squat clips versus 30 newly processed non-squat clips (three other exercises, side/diagonal views, the same five held-out participants). All negative clips decoded successfully (4,522 frames). Results:

| Metric | Existing | Research candidate recovery |
|---|---:|---:|
| Squat clips with at least one candidate | 14/30 (46.7%) | 21/30 (70.0%) |
| Other exercise clips with a false squat candidate | 2/30 (6.7%) | 5/30 (16.7%) |
| Balanced exercise-presence accuracy | 70.0% | 76.7% |

All 14 original squat detections were retained and seven previously missed squat videos recovered. Three additional other-exercise false positives appeared. The detector stays research-only (no white/red lights or production release). Test the method with annotated per-repetition timestamps and independently labeled non-squat footage before deployment. The 40 local JS tests passed, including ambiguity, long gap and independent displacement gates.
