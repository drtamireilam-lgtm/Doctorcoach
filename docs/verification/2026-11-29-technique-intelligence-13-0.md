# Technique Intelligence 13.0 — advanced bar coverage and assisted checkpoints (LAB)

## Development decision

A rotation-tolerant immutable polar template prototype, then a ring/appearance variant, failed to improve the five v12 incomplete development scans. Those prototypes were discarded; the prior conservative automatic tracker remains unchanged. No claim of improved automatic tracking or identity recognition is made. Instead the release improves safe usability after tracking stops and preserves usable evidence from partial segments.

## Implemented

- A local-video coverage report counts only time between consecutive eligible observed positions (at most 0.12 s apart); provisional, missing, skipped and pre/post-scan time are shown as unobserved. This is coverage, not confidence or accuracy.
- Advanced tracking workflow: advance to a clear frame after loss, mark the same hub and resume. The first observed position of every appended manually seeded run is explicitly marked as a checkpoint; the graph, motion candidates and velocity segmentation break at checkpoints even if timestamps happen to be close. No interpolation, no automatic identity assertion. The aggregate report and JSON export expose coverage, gaps and manual checkpoints.
- Deadlift body/bar timing agreement within observed parts of an incomplete recording is displayed separately; it never increases the full-scan supported count, and any manual reseed disqualifies the whole bar scan from full comparison. No physical velocity or official grading from this evidence, no load changes.

## Selected developmental video experiment

MyDeadlift Dataset v1 (DOI 10.17632/w5prmmxyt9.1; CC BY 4.0), same eight manually selected videos as v12, 926 decoded frames at 30 Hz. After automatic failure, five approximate bar-center seeds were visually selected at 2 or 2.8 s. No external independent identity or position annotations. See `apps/doctorcoach-standalone/research/powerlifting-judge/docs/bar-checkpoint-audit-13-0.json` and the script `audit-bar-checkpoints.mjs`.

| Measure | Single initial seed | Assisted checkpoint |
|---|---:|---:|
| Eligible image observations | 503 | 656 |
| Eligible frame fraction | 54.3% | 70.8% |
| Continuous observed seconds (sum) | 16.499 | 21.166 |
| Manual reseeds | 0 | 5 |
| Reaches final sampled frame | 3/8 | 6/8 |

The additional 153 eligible observations represent a 30.4% increase in this selected development set. Reaching the end is not complete continuous coverage; two assisted scans still stopped before the last sample. No claim of improved rep-count accuracy. Only aggregate results and reproducible approximate seed parameters are committed, not source footage or individual tracks. Multi-repetition engineering traces for squat, bench and deadlift verify that interrupted cycles do not become counted complete cycles; these are synthetic tests, not real-video validation.

## Verification

178 judge tests and 2,285 app tests passed (2,463 tests), including the byte-for-byte inventory of 185 V93 video/poster pairs. Typecheck, isolated build/configuration, and mobile browser checkpoint/coverage JSON export and language switching verified; no browser errors or external requests. The prior real-video technique smoke covers squat, bench and deadlift separately. No changes to production, production settings, user data, or training load.

Remaining: independently labelled, varied real-video multi-repetition datasets; better automatic reacquisition under occlusion/rotation; physical calibration and proof of actual bar identity. Do not promote experimental evidence to competition judging.
