# Technique Intelligence 22.0 — Smart Joint Recovery

## Implementation
- After 21.0, target only selected-side unavailable slots with a single person observed on the full frame, and a nearby original measured full-frame anchor. Multi-person/no-person slots and already valid samples are not targeted; newly observed multi-person retry states remain explicit in the adaptive trace.
- Two bounded full-body crops based on available full-frame body landmarks and neighboring anchors, with 28% and 12% padding and max-side 640 and 768. Cap 80 frames, two actual image inferences per frame. The crop never defines a presumed joint position.
- Normalize both results to the original frame and recompute angles at the original aspect. Both actual detections must qualify for the fixed side and agree on target joint positions (0.045 image heights) and combined angle (15°). At least two existing same-frame target points must agree (0.065 image heights); available original full-frame anchors must also be compatible. Reject off-time, missing, conflicting or ambiguous observations. Use one whole crop result, not mixed joints, and never propagate a crop-derived anchor into subsequent plans.
- Bilingual focused scan, baseline reuse through 21.0, local evidence summary/export, cancellation leaves prior full-frame/adaptive observations intact. No interpolation, verified identity, official judgment or physical speed through missing observations.

## Native actual-video development replay
Same four public clips, pinned model, native CPU MediaPipe Python 0.10.32, same exact source hashes and timings as [21.0](2026-11-29-technique-intelligence-21-0.md). Two original-resolution image crops per selected 10 Hz timestamp were separately resized using OpenCV and inferred using the pinned model. Crop plans and extraction outputs were matched by SHA-256; no source media, poses, individual crop plans or reference labels committed. Same bar seed/tracker, approximate previously selected upper windows, no count-driven threshold retuning.

| Clip | Previously unavailable slots | Two-scale inferences | Recovered | Eligible observations 21→22 | Body candidates 21→22 | Fused candidates 21→22 |
|---|---:|---:|---:|---:|---:|---:|
| Landscape squat | 12 | 24 | 6 | 47→53 | 0→0 | 1→1 |
| Landscape bench | 4 | 8 | 3 | 45→48 | 1→1 | 1→1 |
| Landscape deadlift | 0 | 0 | 0 | 37→37 | 2→2 | 2→2 |
| Portrait squat | 0 | 0 | 0 | 79→79 | 4→4 | 1→1 |
| **Total** | **16** | **32** | **9** | **208→217** | **7→7** | **5→5** |

56.25% of remaining unavailable slots recovered; 217/224 (96.9%) observed selected-side usable slots vs 208/224 (92.9%). Seven slots remain unavailable/disagree (six insufficient two-scale detection; one conflicting scales). Longest contiguous run increased 2.5→2.8 s (landscape squat) and 5.5→6.6 s (bench). The landscape squat now has two measured partial extensions with upper closure, but without adequate initial top evidence neither is claimed as a complete body cycle. All five fused candidates still match approximate visual upper windows. No new full candidate; coverage does not prove accuracy or rep recovery. Four reused clips, no independent human/sensor ground truth or actual browser performance measurement.

Aggregate: `docs/smart-joint-public-development-22-0.json` under Judge. Reproduction:
1. Use 21.0 input videos and both full-frame pose passes.
2. `node scripts/audit-smart-joint-public.mjs plan CLIPS BASE_POSES RETRY_POSES PLANS`
3. `python scripts/extract-smart-joint-crops.py CLIPS PLANS CROP_RESULTS` with pinned model and native MediaPipe 0.10.32.
4. `node scripts/audit-smart-joint-public.mjs audit CLIPS BASE_POSES RETRY_POSES PLANS CROP_RESULTS DEV_SEEDS PORTRAIT_SEEDS OUTPUT`.

## Verification
Engineering tests include bounded ROIs, remap geometry, actual-shaped same-time two-scale acceptance, incomplete/conflicting/multi-person results, fixed-side original anchors, no cross-frame assembly, and the actual asynchronous UI action with mocked crop observations, localization and reset. Ninth phone-layout smoke checks focused controls and isolation; actual model evidence comes from the native public replay. CI results recorded on PR #119.
