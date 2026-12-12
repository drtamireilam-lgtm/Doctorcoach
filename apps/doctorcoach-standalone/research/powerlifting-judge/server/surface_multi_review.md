# Independent multi-repetition review (3.13, research only)

The single-clip review format previously admitted one bottom window per source. A multi-rep clip must instead be reviewed in full, with no displayed model count, anchors or predictions. Reviewers record each repetition in chronological order, can explicitly mark uncertain timing, and independently attest that all reps were recorded. Timing can be recorded even if the required anatomical surfaces are hidden; it must not be treated as landmark evidence.

```sh
python server/surface_clip_review_kit.py PRIVATE_SPEC.json PRIVATE_MEDIA PRIVATE_KIT --multi-rep
python server/surface_side_review.py PRIVATE_SOURCE.mp4 PRIVATE_SIDE_PLAN.json PRIVATE_REVIEW_EXPORTS.json SESSION_ID
```

The private reviewer exports use `dc-private-multi-clip-review-v1`. Combine the independent `reviews` arrays privately without changing reviewer attestations. The timing evaluator checks exact source hash, ordered non-overlapping intervals, distinct reviewer identifiers, complete count agreement, and overlapping reviewer intervals. It reports count mismatches, abstains on disagreement/unknown timing, and compares automatic candidate times only when consensus exists. It never verifies anatomy or enables release. Frame-level point labels remain a separate blinded review against exact decoded frames; no release until independent held-out sessions and real end-to-end validation pass.

## Local observations, 2026-12-11

- A second public Qwen3-VL-4B-Instruct Q4_K_M package and Q8_0 projector were hash/size verified and executed with the existing isolated llama.cpp CPU CLI. The strict blank control withheld all point geometry. Three exact full-frame inputs from the prior side-view experiment were re-decoded and their hashes matched. The second model also abstained from athlete identity and both anatomical surfaces on all three; it returned unknown side rather than claiming a side. No independently verified landmark pairs. This is an actual model comparison, not a verified accuracy measure.
- A blind multi-rep review kit was generated privately for three uploaded squat-view sources, 1,374 sequential indexed previews, 87 sprite sheets, with originals preserved. A separate private 21-frame anatomical review kit contains no prior coordinates or model output. Session independence has not been established, and no reviewer submissions have been received.
- The browser interaction tests use a simulated DOM. A fresh attempt to install the Playwright Chromium headless shell was blocked by a download HTTP 403; real browser interaction remains unverified. All local Python and Node research tests passed. No private media, review exports or model weights were committed or used in CI; no LAB or Production deployment.
