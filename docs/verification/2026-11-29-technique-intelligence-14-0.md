# Technique Intelligence 14.0 — local blinded landmark benchmark (LAB candidate)

Starting point: 13.0 (`748e9ff`) added manual checkpoints and reported observed time, but explicitly did not establish actual bar identity or accuracy. This release adds evaluation instrumentation before another tracker tuning cycle. The underlying tracking algorithms are unchanged.

## Implementation

- Human labels use an exact local SHA-256 recording fingerprint, lift, image dimensions, timestamp, visibility category and same-hub normalized position. The reviewer self-attests independence and a predetermined sampling schedule. Model exposure disables reference export; switching recordings clears reference draft and comparison. Public source does not include personal video, labels, hashes or tracks.
- The app exports a minimal benchmark trace, imports same-clip annotations, compares in the browser and exports a local JSON report. Equivalent standalone Node CLI supports batch studies without a web UI.
- One-to-one mutual-nearest timestamp matching within 25 ms; tied/reused/unmatched positions are withheld. Only explicit eligible positions are scored. Visible availability, conditional accuracy at 2% image diagonal, all-visible success, mean/median/p95 position error and eligible observations while obscured or absent are separate fields. Manual checkpoints and automatic recovery events are counted separately; those counts do not certify identity. Uncertain frames are excluded and unmatched negative labels are disclosed.
- No official judging, calibrated physical accuracy, automatic training updates, or new tracker-performance claims.

## Validation protocol for next real-video study

1. Freeze the participant/clip-level split and a sample timestamp schedule before viewing tracker output. Include varied camera perspectives, plate appearances and occlusions in squat, bench and deadlift; include partial and multiple repetitions.
2. Two independent reviewers label the same hub and visibility categories separately; use pseudonymous reviewer codes. Store private files separately. Compare against each reviewer without merging uncertain labels into a perfect result.
3. Run baseline and proposed tracking methods on identical clips, report eligibility and spatial accuracy together, audit false detections during occlusion and near reseeds; record failure clips rather than selecting successes. Report manual assistance and automated reacquisition separately. Existing timing pilot can evaluate event timing against two reviewers; do not substitute reference positions for rep/event annotations.
4. Use the same metrics and thresholds for the held-out comparison. Tune only on development clips. No claim of official competition judging, physical velocity accuracy or generalization until independently tested.

## Verification

Baseline: 178/178 Judge tests. New automated tests cover position and availability denominators, exclusive timestamp pairing, exact clip matching, malformed data, empty/ambiguous evidence, and bundled bilingual UI state/reset with synthetic observations. The full local Judge suite and offline build were exercised. The browser smoke test is provided but not passed in this environment: the installed Chromium launcher lacks its executable. No real-video labels or independent accuracy data were available in this task. No production, user data, load prescription or live deployment was changed.
