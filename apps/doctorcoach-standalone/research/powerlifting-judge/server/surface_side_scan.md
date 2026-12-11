# Side-view timing scout (3.12, research only)

The paired-plate route intentionally abstains when a side-on video exposes one overlapping plate. A separate offline scout now looks for one dominant complete red-disc component, continuity in position and area, a valid background-motion segment, and observed vertical descent and ascent around an interior reversal. Multiple distinct windows are retained. The main `analyzeVideo` route still uses the original paired scanner; this scout is not a lift classifier, athlete identification, anatomical checkpoint, or competition judgment.

```sh
node server/surface_side_scan.mjs PRIVATE_PLAN.json PRIVATE_SOURCE.mp4
```

The output binds the observations to the source hash, preserves a list of candidate timing windows and leaves anatomical verification, official judgment, and release eligibility false. Do not send private clips, coordinates or labels to Git/CI.

## Local observations (2026-12-11)

- A newly available ten-clip set included three squat-view candidates; the existing paired scanner found no windows in those three. The experimental side scanner generated three distinct timing candidates from one multi-repetition side-on clip and no windows in the other nine clips. This is a coverage observation, not an independently verified timing accuracy estimate. The other clips include non-squat and obstructed views; the scanner must never be treated as a general classifier.
- A preliminary uncorrected single-plate scout was used to select three exact private source frames for real offline Qwen2.5-VL inference. All three structured outputs abstained from athlete identification and both anatomical surfaces; no complete point pair was produced. These are model outputs only, not anatomy. The corrected side scanner produced slightly different sample times; this experiment does not validate its timing against an independent reviewer.
- Synthetic tests cover two separated reversals, stationary plates and camera-only translation. The scanner still requires independent complete-clip timing assessment on separate sessions, visible same-side landmark comparisons, and end-to-end review before any LAB release. No deployment.
