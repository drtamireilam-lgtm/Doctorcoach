# 30.0 — Adaptive motion recovery

## Development result

- Same actual bench clip, 555 source frames at 30 Hz, same six manual texture checkpoints and source-matched bar observations as 29.0.
- 284 accepted grayscale appearance observations, four supported descents, no supported ascents or complete cycles, zero confirmed automatic recoveries.
- Two short-loss searches expired, one checkpoint encountered ambiguity, one lacked enough trusted history to recover. No coverage improvement is demonstrated.
- Controlled synthetic replay confirms three actual consecutive confirmations, visible recovery, no interpolation, separate segments, timeout, cut, time discontinuity, insufficient history and ambiguous-candidate rejection.
- 334/334 local automated tests passed, including UI integration. Local Chromium executable unavailable; dedicated CI includes a decoded-video mobile browser smoke for the new mode.
- The current mode is optional. No raw private video, checkpoints or observations are committed.
- Appearance correspondence is not independently annotated identity. Do not interpret the count as accuracy.

## Acceptance-driven continuation

These are proposed engineering gates, not achieved measurements or official federation certification. Continue iterating on failures rather than declaring success based on synthetic tests alone.

| Gate | Required evidence |
|---|---|
| 31 — Freeze an independent evaluation set | All three lifts, multiple athletes and views, wrap-free bench, varying lighting, occlusion, camera movement and distractors; separate tuning and held-out sets with independent human phase and feature labels. |
| 32 — Robust observed tracking | On eligible held-out samples, target at least 95% visible feature matches within a predeclared tolerance; report coverage, localization errors, misses, false reacquisitions and subgroup results. Zero observed identity switches on the test set is a gate, not a proof that switches cannot happen. |
| 33 — Full phase continuity | Target at least 90% complete eligible cycle coverage, with phase counts and timing independently annotated; explicitly report gaps, rejected clips, and false positives. Never synthesize evidence for missing observations. |
| 34 — Coach review workflow | Test real user inputs, video import, Hebrew/English, phone layout, manual overrides, review/export, cancellation and source isolation. Compare reports to human coach annotations. |
| 35 — Release readiness | Reproducible held-out results across lifts, performance on representative phones, privacy review, regression suite and documented known limitations. Do not represent this as official competition judging without separate validation. |

Thresholds may be refined before evaluation, but not retroactively changed to turn a failing held-out result into a pass. An independent dataset and annotations are not yet available at the required scale. Until those gates are demonstrated, the product remains a coaching-review prototype.
