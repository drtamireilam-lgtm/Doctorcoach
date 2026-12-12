# Automatic multi-window vision input (3.17; research-only)

The previous vision bridge built one paired-red-bar ROI. Side and far-yellow
scouts produce multiple provisional windows, which need separate exact source
samples instead of a manually selected still. This helper uses the full frame
and selects nine actual presentation frames at 0.1-second offsets around each
observed candidate. It rejects wrong source hashes, dimension mismatches,
insufficient/overlapping samples, and non-candidate results. The dry-run output
contains private frame identities and crop digests, not pixels or predictions.

```sh
python server/surface_multi_window_vision.py PRIVATE_CLIP.mp4 PRIVATE_SIDE_PLAN.json PRIVATE_INPUT_PLAN.json
```

Each group may be passed to the local, isolated vision adapter for research.
Do not join predictions across repetitions or treat the bar reversal as the
true deepest anatomical frame. No manual fallback is permitted; empty windows
mean no automatically sampled anatomy input. All outputs remain ineligible for
release. Independent ground truth and actual end-to-end validation are still
required.

Real private dry-run: five windows, 45 exact full-frame samples; all five center
RGB digests match the previously decoded timing-only diagnostic holds.

A separate local prompt experiment explicitly separated identifying the lifter
from anatomical-side/point visibility. The blank control abstained, but a real
rear-oblique image yielded point coordinates that were not supported by visual
screening (at least one candidate visibly outside the knee region). This is
not an independent annotation or a quantitative accuracy result. The modified
prompt is rejected; do not replace the existing conservative adapter with it.

Potential public training data candidate:
Emres Workspace, *squath_depth*, Roboflow Universe, v1 (2026-04-21),
https://universe.roboflow.com/emres-workspace-kk1qc/squath_depth .
The page declares CC BY 4.0 and 43 images labeled with bar_tip, hip_crease
and knee_top; all 43 are in train, zero in validation/test, no published
trained model. Download requires account sign-in/terms acceptance; no
dataset or annotations were obtained. Do not treat listing metadata as
reviewed labels, confirmed session provenance, or validated anatomy. If
an authorized dataset export arrives, inspect actual annotation definitions,
visibility, licensing, source/session duplication and quality before
considering it for training; still require independent held-out video
reviews. No private material was sent to the provider.
