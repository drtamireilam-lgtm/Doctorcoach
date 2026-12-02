# Deadlift LAB — exploratory engineering check (2026-12-02)

Not an IPF judging model, competition validation, or model training. No production release.

The compact review adds four rows: knee extension, erect standing, anterior deltoid behind bar projection, and controlled two-handed lowering. The first two may show provisional 2-D estimates; the shoulder check requires a human-confirmed level side view, finish frame, visible surface marks and facing direction. A margin of 0.012 image width withholds borderline shoulder results. The bar-return observation requires an eligible continuous bar trace, and reports elapsed time from upper sampled position to return near starting image height. It does not measure platform contact, hand grip, referee commands, or legal lockout. Four reviewed criteria plus confirmation of all applicable faults are necessary for a white light; additional infringements remain manually reviewable.
Rule reference: [IPF March 2026 v3, §4.3](https://www.powerlifting.sport/rules/codes/info/technical-rules).

## Exploratory clips
The local pinned MediaPipe model sampled seven clips at 5 Hz, then the validated trace entered the existing pose motion and reversal detectors. Sources and exact counts in ../fixtures/deadlift-research-summary.json. This is a convenience sample, not a split by athlete and not labeled by competition referees.
- FitnessScape (CC BY 3.0, Half Rack Workout): 36/37 usable body samples, two ascent candidates, one observed reversal. Second ascent lacks observed lowering. Oblique camera and text overlay; no shoulder ruling.
- Two cuts of the same Army instructional sumo source (26–36 and 59–69 seconds): 13/50 and 41/50 usable; no complete ascent candidate, three partial extensions combined. Cuts/occlusion/view changes affect coverage. Not independent athletes.
- Two animations: 4/152 and 38/111 usable; exploratory stress cases only, not human examples.
- Bench and squat controls: 32/36 and 70/70 usable; one and four cycle candidates respectively. These are not official outcomes.

FitnessScape first return: 39 samples at 10 Hz from 0.8 to 4.6s using offline template matching of far plate hub, visually checked contact sheet. Pose ascent candidate 1.2–2.2s; observed return to initial image height at 4.3s (2.1s from upper sample, including hold). Human-reviewed broader start at 0.8s produced same return result. This video is not a valid side view for shoulder assessment. Neither count nor coverage is a judging accuracy metric.

## Verification
All 50 unit tests and build pass. A jsdom 26.1.0 mocked-media smoke passes for all three exercise tabs, deadlift marks, confirmation gating, stale-mark removal and reviewed white light (scripts/dom-simple-review-smoke.cjs; install jsdom separately). It does not verify real playback, layout or MediaPipe in a browser. Browser smoke scenario added for four deadlift rows and confirmed shoulder marking; local Chromium wrapper has no executable binary, so real browser smoke remains outstanding. No model weights or thresholds were tuned on these seven clips; no training took place. No raw videos included in repository. Next validation gate: independent competition clips with athlete-disjoint split and official referee labels, including difficult angles and failed attempts, and actual mobile browser testing.
