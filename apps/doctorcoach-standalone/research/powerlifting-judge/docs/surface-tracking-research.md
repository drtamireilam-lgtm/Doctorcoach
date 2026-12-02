# Manually seeded surface-motion tracking (research only)

Two prototype approaches were compared, both seeded with approximate manually selected hip and knee image patches. These are not independently verified anatomical markings, not official IPF depth, and not a substitute for explicit surface confirmation.

1. Existing browser-compatible grayscale PatchTracker with forward/reverse checks and joint-center motion consistency (5 Hz checkpoints).
2. Dense Lucas–Kanade local-neighborhood optical flow (native decoded frame rate) with multiple corners, forward/backward consistency and robust median displacement, checked against the pinned MediaPipe joint centers at 5 Hz. Both points must remain supported. Loss, low texture, ambiguity, inconsistent geometry or a gap stops the estimate; no restart without a new manual seed. No interpolation across missing data or judging verdict.

Five real video windows (two user-provided weighted squat recordings with rack obstruction, one openly licensed weighted demo and two open bodyweight recordings) yielded 97 checkpoint opportunities. The first approach held only four manual seeds, zero subsequent estimates; the dense flow held four manual seeds, 17 subsequent estimates, 76 withheld checkpoints. One user-video seed was rejected before tracking. In the clean weighted demo, the approximate lateral texture patch survived nine subsequent checkpoints through descent and part of ascent, but it was not a verified hip crease. An alternate anterior-fold seed lost tracking after two subsequent checkpoints. This is a failure of anatomical reliability, not validation of depth. Preserve the existing manual-confirmation flow; do not deploy a visual-patch estimate as automatic anatomy.

The separately generated video demonstration compares the lateral and anterior seed trials on the openly licensed weighted clip. Source: Your Move, CC BY-SA 4.0, https://commons.wikimedia.org/wiki/File:Barbell_back_squat_exercise_demonstration.webm ; altered by sampling, overlays and layout, derivative under CC BY-SA 4.0. No user-supplied video, image, landmark trace or personal identifier is committed.

Reproduce with an authorized local clip and pose trace. The JSON manifest has clip, trace, framesRaw (5 Hz grayscale byte array for JS), width, height, times, side, seed (normalized hip/knee coordinates). Python reads native video frames, JS reads checkpoints. Outputs never contain official decisions:
```sh
node scripts/surface-tracking-research.mjs manifest.json patch-report.json
python scripts/track-surface-optical.py manifest.json optical-report.json
node --test tests/*.test.mjs
python tests/test_surface_optical.py
```
Verification: 43 Node tests passed, plus 2 synthetic optical-flow tests. These prove basic mechanisms, not real-world anatomical accuracy. All production source remained unchanged.
