# Technique Intelligence 15.0 — Smart Hub 4.0 experimental context recovery

Continues 14.0 on the same proposed integration branch. The previous immutable patch tracker may lose a fast-moving feature after occlusion when displacement exceeds its short search window. Do not modify the production/default model on the basis of synthetic examples.

## Implemented

- Optional Smart Hub 4.0 mode (manual or confirmed non-hybrid proposal), preserving the existing Smart Hub 3.0, other methods and default selection. Its motion corridor uses median recent eligible movement, bounded forward projection and the last observed position to include slowing/reversal. It searches the reachable region, not just the predicted spot.
- Three disjoint texture bands around the seed supply frozen centre and context observations. Requires textured core and middle band; insufficient evidence cannot enable a new recovery. Four temporally consistent unique matches before emitting a recovered sample, with a discontinuity marker. No backfill or interpolation.
- If two indistinguishable, spatially separate hubs compete, ambiguity remains latched even if one later leaves the search corridor: reseed required. Context is image evidence, not proof of identity. Existing red-plate disagreement and timestamp discontinuity checks remain conservative. Recovery is bounded to 0.95 s and four episodes.
- Bilingual tracking selection, retention at manual checkpoint, provenance in benchmark trace. No official judgment or automatic training/load updates.

## Engineering comparison

15 deterministic translated-texture cases: 5 conditions for each of squat, bench and deadlift, including wide displacement, slow motion, reversal and competing identical/centre-lookalike features; each contributes 43 frames, including 14 hidden. Compare baseline Smart Hub 3.0 to opt-in 4.0 against exact generated image positions within 2 pixels. Results reproducible using `scripts/audit-context-recovery.mjs`; aggregate and per-case counts in `docs/context-recovery-engineering-15-0.json` within the Judge directory.

| Metric | 3.0 | 4.0 |
|---|---:|---:|
| Correct positions / all visible labels (435) | 201 | 342 |
| Correct visible fraction | 46.2% | 78.6% |
| Observations after occlusion | 51 | 192 |
| Recoveries (15 scenarios) | 3 | 12 |
| Recovered wide-displacement scenarios | 0/3 | 3/3 |
| Identical competing-hub cases recovered | 0/3 | 0/3 |
| Wrong eligible visible positions / eligible while hidden | 0 / 0 | 0 / 0 |

These are constructed engineering fixtures, not real-video evidence. A competitor was initially recovered in a bench-like duplicate scenario because the second candidate left the corridor; the ambiguity latch corrected that behavior in all three duplicate scenarios. No claims of rotation robustness or independently verified accuracy. MyDeadlift published dataset access was attempted but returned HTTP 403 from this workspace, and independent bar position annotations were unavailable. The public dataset source is Conanta and Virginia, DOI 10.17632/w5prmmxyt9.1, CC BY 4.0; its angle labels are not independent hub-position labels.

## Verification

194/194 Judge tests passed, including both new algorithm and bundled UI coverage; standalone HTML built. A mobile browser smoke test is provided for the new recovery workflow; the local Chromium launcher lacks the actual executable. The existing production tracker and LAB configuration remain unchanged. Real video holdout comparison with 14.0 annotation system is still required before changing default behavior.

A path-scoped GitHub Actions validation workflow was added to run the two mobile browser smoke tests and the Judge regression suite on future relevant pull requests. The remote result is not presumed.
