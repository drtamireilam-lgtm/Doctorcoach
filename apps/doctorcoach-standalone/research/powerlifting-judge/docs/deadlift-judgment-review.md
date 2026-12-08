# Deadlift Judgment — full ascent review (LAB candidate)

## Workflow
1. Select Deadlift and a local video; track the same bar feature continuously across the attempted ascent.
2. Pause and mark the start of ascent and the **actual observed end of ascent** before deliberate lowering. Include any intermediate reversal, even if the attempt continued.
3. For a fixed camera, attest a static shot. Alternatively before starting bar tracking, seed the bar and two separated stationary reference points on the same initial frame. Select background translation correction after tracking; attest that both details are stationary and there is no zoom, rotation or cut. The two reference tracks must remain valid and approximately preserve their separation vector; otherwise correction is withheld. This only approximates image translation, not perspective or rotation.
4. Optionally scan pose and record human observations of thigh support and lockout. Run the review to inspect the graph and seek to candidate frames. Export a local JSON report.

## IPF 2026, section 4.3 / 4.3.1
Real downward movement before the final position and actual thigh support are disqualifying. Slight terminal settling during shoulder retraction and sliding up the thigh without support are not automatic faults. Stalling without descent is not itself a disqualification. Source: https://www.powerlifting.sport/fileadmin/ipf/data/rules/technical-rules/english/2026_IPF_Technical_Rulebook__effective_01_March_2026__v3.pdf

The detector uses a three-observation median and flags a projected drop of at least 0.6% image height held across at least 100 ms; alternating excursions at least 0.3% image height are flagged separately. These are **engineering detection thresholds**, not competition tolerances. A short near-terminal excursion is marked for settling review, not automatically accepted. A synchronized same-side knee re-flexion/stall/resumed ascent near the thigh is an optional hitching indicator, not evidence of actual thigh support. Unobservable or provisional tracking, time gaps over 120 ms, reseeds inside the marked window and unconfirmed camera mode or lost/inconsistent references in translation mode make the result unavailable. No missing data are interpolated. No official pass/fail, commands, calibrated physical measurements, coaching changes or independent validation are asserted.

Local verification: 194 tests passing (including the existing squat-depth overlay tests), including the offline UI harness and synthetic motion/pose cases; standalone HTML build passes. Not yet validated by independent competition judges or live mobile browsers. No production deployment.

Real-video smoke: local red-plate tracking and two stationary background references on one user-provided competition recording preserved continuous tracking over the marked ascent; no clear pre-lockout reversal was resolved. Alternate tracker modes lost bar coverage and correctly withheld a result. No private video, frame trace, identity or media was committed. This single recording is not independent validation.
