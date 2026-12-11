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

## Far-yellow rear-oblique scout (3.16)

A newly supplied rear-oblique view exposed a complete small yellow plate while
the nearest multicolored plate was clipped. The pre-existing red-only scouts
produced no candidate windows. This opt-in research mode uses yellow components
with a separate size threshold and retains camera-motion compensation,
dominance, continuity and reversal requirements. It is not an automatic
multicolor or lift classifier, and does not alter the runtime analysis route.

```sh
node server/surface_side_scan.mjs --far-yellow PRIVATE_PLAN.json PRIVATE_SOURCE.mp4
```

In the new real-source exploration, five candidate reversal windows were
returned in this one recording; none in five other tested clips. This is
unreviewed candidate timing, not accuracy or generalization. A privately
rendered diagnostic with five exact source-frame holds and half-speed
following motion was decoded and compared against the held source images.
A local full-frame/crop Qwen3-VL comparison on the new rear-oblique recording
returned uncertainty for both anatomical surfaces in both inputs. No
independent timing/point labels, anatomical judgment or deployment. Do not
count copies as additional sessions or treat visible bar motion as depth.
