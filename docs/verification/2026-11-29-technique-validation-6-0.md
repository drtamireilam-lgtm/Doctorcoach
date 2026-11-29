# Technique Validation 6.0 — alternative timing, angle windows and local Smart Training handoff

## Implementation
- Raw Technique 5.0 events are retained unchanged. An additional timing method reports projected wrist lower-band entry (bench, both sides of a contiguous observed plateau required), first sample of the observed stable upper pair (deadlift, later confirmation retained), or original minimum joint-angle indicator (squat). Nothing is inferred through lost frames or across people/sides. This is not legal pause, anatomical lockout or depth.
- Three-frame angle review reports the center raw value, median, observed range, and window. It requires contiguous usable same-side geometry and angle range at most 25 degrees; high variation and missing frames are withheld. Median never replaces the raw event measurement or changes candidate count.
- The same human reference can be compared against raw, alternative or bar timing separately, with prior reference/recording/coverage gates. No automatic technique classification.
- `dc-smart-training-technique-review-v1` exports minimal observed-event data without video, fingerprint, landmarks, reference, workout ID, patient or athlete information. Signed-in isolated LAB Progress offers a local read-only JSON import; input validation strips extraneous fields, rejects claimed validation or automatic-load flags, invalid timings/angles and mixed kinds. There is no API write, training attachment or adjustment of RPE/weight. The data are externally supplied and not authenticated.

## Descriptive external angle study
48 public MyDeadlift clips (the earlier 24 plus 24 deterministically spaced unused clips, eight from each of three file groups); one excluded by exact source-frame/complete CSV index alignment, 47 analyzed and 936 decoded source frames. 27 in published training split and 20 testing split; no model retraining. On **identical eligible center frames** with three available angle values and range <=25 degrees, absolute disagreement with the published table:

| Channel | Eligible centers | Raw MAE (deg) | Median MAE (deg) |
|---|---:|---:|---:|
| Left knee | 318 | 9.35 | 8.99 |
| Right knee | 127 | 7.70 | 7.00 |
| Left hip | 296 | 8.37 | 8.29 |
| Right hip | 102 | 7.30 | 7.67 |
| Torso lean | 535 | 5.03 | 4.83 |

The table is not independently established ground truth; definitions, side and annotation provenance unknown. Angle-level study has no app-specific torso continuity gate; actual event review is more restrictive. Median did not universally improve agreement, and the published testing split had extremely sparse right-side coverage (1 knee and 2 hip eligible centers). No confidence of improved anatomical accuracy or generalization. Source: Ivan Conanta and Gloria Virginia, MyDeadlift, DOI 10.17632/w5prmmxyt9.1, CC BY 4.0; aggregates only.

## Timing study (prior recorded 192 clips)
Bodyweight squat 211 complete candidates (162 stable angle windows); studio squat 4 (1 window); studio bench 3 (3 windows); selected deadlift 6 (4 windows); competition bench 0 complete. Alternative timing is not combined with raw counts. Comparing separate observed studio bench pose and manually seeded bar lower-band entry, mean absolute time difference **0.133 s raw vs 0.289 s alternative** across three candidates. Alternative is not demonstrably better; it measures a different projected feature, and stays explicitly separate. No reference labels or ground truth were inferred. Independent observer labels remain outstanding. See aggregate artifacts in `research/powerlifting-judge/docs/`.

## Verification
Judge 153/153 (five new temporal cases) plus standalone app 2,276/2,276 (three new handoff parser cases), typecheck and isolated build; local browser acceptance and actual local application import use synthetic engineering fixtures and selected public videos, not human ground truth. No production or schema/data changes. Real physical iPhone/Safari testing still outstanding.

The browser video fixture checks completed for all three lifts, including raw and alternative timing comparisons against the same synthetic fixture labels and a real exported JSON report. Raw matched 4/4 squat, 1/3 bench, 1/1 deadlift fixture candidates; alternative bench matched 0/3. These are engineering fixtures, not blinded validation. A first signed-in pilot exposed a misplaced Progress panel; corrected its location, rebuilt the isolated app and re-ran both languages successfully. Hebrew and English Chromium emulated iPhone 13 touch pilots verified the real exported JSON import, table rendering without page overflow, clearing, invalid-file rejection, no training/program mutation requests and identical saved workout state. Both had no browser JavaScript errors or external requests. Typecheck and isolated static configuration verification passed after the correction.
