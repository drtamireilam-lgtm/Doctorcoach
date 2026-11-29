# Technique AI 5.0 — local evidence and reference comparison (isolated LAB)

## Scope
- Squat: projected knee/hip angles and vertical difference between model joint centres; this is not a hip-crease/knee-top surface test or legal-depth determination.
- Deadlift: projected same-side knee and hip angle near observed end of ascent; torso lean when observed. No automatic lockout classification.
- Bench: projected elbow angle and separately observed bar lower-band stillness; no inference of chest contact, legal pause, or lockout.
- Pose and bar events stay separate. Partial movements remain excluded from event comparison. No automatic training changes, grades, official calls or physical measurements.

## Human reference workflow
Before local model exposure, a reviewer may mark paused frames, optionally record a visual finding, undo marks and lock the reference. The exact file is fingerprinted locally with SHA-256 (up to 50 MB); the fingerprint plus lift and duration binds an imported reference. A prior local model/track run prevents local blind-locking. Externally annotated files can be imported after analysis but require explicit attestations. Whole recording and contiguous sample timing are required for comparison (first/last coverage, maximum 0.35 s gap); missing landmark observations stay missing. Reference and candidate events are matched separately by method, one-to-one, maximum cardinality and then minimum absolute error, within 0.35 s. Unmatched counts are preserved, including negative clips with zero reference events. No comparison of legal verdicts; the user attests completeness and blinding, which the app cannot independently verify. Reference and report exports are local and do not contain video or landmark arrays.

## External descriptive comparison (actual data)
MyDeadlift, Ivan Conanta and Gloria Virginia, DOI 10.17632/w5prmmxyt9.1, CC BY 4.0. Of 24 previously selected public development clips, 23 had matching frame counts and contiguous 1-based reference row indices; one was excluded. New pinned MediaPipe inference on 458 exact decoded source-frame indices. Both sides are compared separately to the same published table, not picked by closest agreement. 13 clips are in the published training split, 10 in the published testing split; none was used to retrain the installed model here. The published angle definitions, side, annotation method and ground truth status are not established, and the frame indexing convention is inferred. Therefore these are descriptive differences, **not measured model error against independent ground truth**.

| Channel | Matched frames | Mean absolute difference (degrees) |
|---|---:|---:|
| Left knee | 309 | 12.17 |
| Right knee | 116 | 11.85 |
| Left hip | 336 | 12.03 |
| Right hip | 119 | 12.93 |
| Torso lean | 421 | 5.89 |

Aggregate-only artifact: `research/powerlifting-judge/docs/external-angle-table-audit-5-0.json`. No raw video, landmarks, clip names or per-frame table exported. These discrepancies do not justify near-extension thresholds for automatic judging; keep evidence descriptive.

Studio bench (YMove, https://ymove.app/free; no raw redistribution): manually seeded prior proven tracking at 0.5 s, 429 eligible frames, 3 bar events and 3 independent pose candidates. Observed lower-band stillness: 0.867, 0.967, 0.900 seconds. The bar scan did not cover the first 0.5 seconds, so whole-recording reference comparison is withheld. No official pause/contact judgment.

## Verification
Standalone regression 2,273/2,273; Judge 148/148 including six new technique cases; typecheck and isolated build. Local browser acceptance uses selected source clips and engineering timestamp fixtures: not blinded human labels. No production deployment or schema/data changes. Independent observer annotation and prospective validation remain outstanding.

Final built LAB browser acceptance in Chromium iPhone viewport passed on all three selected local clips. Fixture comparison results: squat 4/4, bench 1/3 (2 unmatched references and 2 unmatched candidates, including one deliberately mismatched fixture), deadlift 1/1. The bench minimum projected angle occurs at a different time than lower-band entry during stillness; prior attempted fixture expectations incorrectly assumed a match. The final test independently enumerates one-to-one matches within tolerance and verifies missing/extra reporting rather than forcing matches. Manual lock, duplicate mark/undo, fingerprint equality, rejection of mismatched import, external import attestations, bilingual rendering, export, clearing after revoking attestation and source reset passed; no external requests or browser JavaScript errors. These fixture numbers are **not accuracy or human ground truth**. Physical iPhone/Safari acceptance remains outstanding.
