# Deadlift Judgment — full ascent review (LAB candidate)

## Workflow
1. Select Deadlift and a local video; track the same bar feature continuously across the attempted ascent.
2. Pause and mark the start of ascent and the **actual observed end of ascent** before deliberate lowering. Include any intermediate reversal, even if the attempt continued.
3. Confirm a fixed camera with no pan, zoom or cuts. The current app tracker is image-based only; moving-camera videos require review elsewhere (no automatic stabilization in this change).
4. Optionally scan pose and record human observations of thigh support and lockout. Run the review to inspect the graph and seek to candidate frames. Export a local JSON report.

## IPF 2026, section 4.3 / 4.3.1
Real downward movement before the final position and actual thigh support are disqualifying. Slight terminal settling during shoulder retraction and sliding up the thigh without support are not automatic faults. Stalling without descent is not itself a disqualification. Source: https://www.powerlifting.sport/fileadmin/ipf/data/rules/technical-rules/english/2026_IPF_Technical_Rulebook__effective_01_March_2026__v3.pdf

The detector uses a three-observation median and flags a projected drop of at least 0.6% image height held across at least 100 ms; alternating excursions at least 0.3% image height are flagged separately. These are **engineering detection thresholds**, not competition tolerances. A short near-terminal excursion is marked for settling review, not automatically accepted. A synchronized same-side knee re-flexion/stall/resumed ascent near the thigh is an optional hitching indicator, not evidence of actual thigh support. Unobservable or provisional tracking, time gaps over 120 ms, reseeds inside the marked window and unconfirmed fixed camera make the result unavailable. No missing data are interpolated. No official pass/fail, commands, calibrated physical measurements, coaching changes or independent validation are asserted.

Local verification: 188 tests passing, including the offline UI harness and synthetic motion/pose cases; standalone HTML build passes. Not yet validated by independent competition judges or live mobile browsers. No production deployment.
