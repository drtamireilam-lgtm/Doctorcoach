# Technique Intelligence 16.0 — optional transformed tracking and wrist-motion review

Continues 15.0. Smart Hub 5.0 is an opt-in local review mode; the previous default and 4.0 remain available. No production or live deployment changed.

## Implemented

- Low-pass image preprocessing plus a frozen bank of up to 216 finite transform templates (15° in-plane rotation steps, scale 0.85/1/1.15, moderate horizontal or vertical squeeze). Rotationally tolerant radial signatures shortlist plausible local centers, then three textured channels qualify a match. This is finite image-plane transform tolerance, not arbitrary perspective correction or measured physical rotation.
- Bounded motion corridor and causal four-frame confirmation after loss. An additional surrounding guard region checks competing hubs outside the original motion corridor before re-entering the metric stream. Ambiguity latches and missing frames are never filled.
- Continuity arbitration: the never-interrupted original 4.0 context tracker may carry ordinary visible frames when affine evidence is inconclusive, with no fabricated transform. Disagreement between direct matches is withheld; any gap permanently disables that fallback. It cannot select a recovered identity. This addressed a real bench development regression observed in an affine-only prototype.
- Half-speed playback for computational headroom with original media timestamps and restoration of prior playback rate. Bilingual mode and local report, optional transform metadata in benchmark trace.
- Same-video local pose review compares visible wrist displacement around recovered bar segments only when measured single-person pose is continuous. Distinguishes support, opposition, conflict, inconclusive and unavailable; no contact or identity proof and no metric eligibility changes. Pose comparisons are tested with engineered data, not independently validated human motion.

## Generated engineering comparison

12 generated image scenarios, 4 for each lift, 330 visible and 54 hidden frames. Positions scored within 2 pixels of exact generated positions. Reproduce with `scripts/audit-affine-recovery.mjs` in Judge directory; see `docs/affine-recovery-engineering-16-0.json`.

| Metric | 4.0 context | 5.0 transformed/continuity |
|---|---:|---:|
| Correct visible positions | 57/330 | 279/330 |
| Rotation-only positions | 12/96 | 96/96 |
| Squeeze-only positions | 21/96 | 96/96 |
| Rotated-gap scenarios resumed | 0/3 | 3/3 |
| Identical competing-hub scenarios resumed | 0/3 | 0/3 |
| Wrong eligible positions / eligible hidden positions | 0 / 0 | 0 / 0 |

These deliberately constructed scenes do not represent real-world accuracy or generalization.

## Three open-licensed real-video developmental clips

Source: FitnessScape, *Half Rack Workout*, 19 March 2025, Creative Commons Attribution (linked source pages include licensing and uploader attribution):

- [Squat demonstration](https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm)
- [Bench press demonstration](https://commons.wikimedia.org/wiki/File:Bench_press_-_exercise_demonstration_video.webm)
- [Deadlift demonstration](https://commons.wikimedia.org/wiki/File:Deadlift_-_exercise_demonstration_video.webm)

The videos were retrieved locally, decoded at 320×180 and 30 Hz. The left near-hub position was approximately visually marked at fixed one-second intervals before inspecting any tracker output (single approximate visual annotation by the developer assistant; not independently validated). Seed was first visible selected frame (0 s for squat/bench, 1 s for deadlift because the intro frame is absent). Both modes used identical decoded frames and seeds. 23 visible approximate reference labels; 1 absent. Distance threshold 2% image diagonal (7.34 px). The aggregate-only audit is `docs/affine-public-development-16-0.json`; decoder workflow: `ffmpeg -i clip.webm -vf fps=30,scale=320:180,format=rgba -f rawvideo -` to a local `.rgba` file. Script `audit-affine-public-video.mjs` consumes those frames and a private reference JSON `{lift: {seedAt, labels:[[seconds,x,y],...]}}` with null positions for absent labels. Individual labels, media and tracks are not committed.

| Lift | Eligible frame count 4.0 → 5.0 | Correct sampled positions 4.0 → 5.0 |
|---|---:|---:|
| Squat | 37 → 84 (of 213 from seed) | 1/8 → 3/8 |
| Bench | 213 → 213 (of 213 from seed) | 8/8 → 8/8 |
| Deadlift | 78 → 192 (of 192 from seed) | 2/7 → 7/7 |
| Total | 328 → 489 | 11/23 → 18/23 |

With the three manually selected seed samples excluded, correct sampled positions improved from 8/20 to 15/20. Bench was initially much worse with the affine-only prototype; continuity arbitration restored the original result (91 transformed observations plus 122 uninterrupted original-context observations). These clips are a development set, not held-out validation; all are from the same studio/video source, sample labels are approximate, unlabelled frames have no position ground truth, and rotation/pose evidence was not independently labelled. Squat still timed out at 3.77 s (7.1 s video)—do not claim complete tracking or full competition readiness. A separate labelled real-video study with varied perspectives, multiple lifters and independent reviewers remains necessary.

## Verification

208/208 local Judge tests and offline build passed, including generated rotation/recovery/ambiguity tests, pose comparison tests and bundled bilingual mode/reset tests. Browser test is added to the dedicated CI workflow; result must be checked separately. No user data, production settings or training load changed.
