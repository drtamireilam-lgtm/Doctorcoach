# Technique Intelligence 18.0 — full-set phase review

## Implemented

Directional turning points from a median-of-three eligible bar track with 1.2% image-height hysteresis, 4% minimum excursion, 0.15 s minimum phase duration, and observed reversal or 0.14 s terminal hold. Unlike requiring a long plateau at every turn, this detects continuous repetitions. Returned squat/bench cycles and lower-start deadlift ascents are candidates only. An ascent with missing endpoints or unpaired descent remains separate; all missing and provisional observations, restarts, checkpoints, and time discontinuities break segments. Phase timestamps, lower dwell, normalized vertical speed, and horizontal endpoint displacement are exported. Same-video local torso continuity and time-nearby relevant projected joint angles support review without changing the bar count. No m/s without the existing separate calibration and review, or official judging.

## Development-only public video audit

Reused the same four excerpts and seed coordinates documented in [17.0](2026-11-29-technique-intelligence-17-0.md), with approximate visual upper-end windows chosen from contact sheets before the phase engine was run. These are not a newly held-out or independently annotated dataset. The squat upper-end quantization criterion was adjusted during development. The bench starts at the lower position, has one observable full descent/ascent cycle, and ends during a further ascent. The deadlift seed is at 1 s after a title transition. Source attribution and dimensions are in 17.0.

| Clip | Visual upper ends | Closed ascent candidates / window matches | Visual complete cycles or lower-start ascents | Complete candidates / window matches |
|---|---:|---:|---:|---:|
| Landscape squat | 2 | 3 / 2 | 2 | 1 / 1 |
| Bench | 2 | 2 / 2 | 1 | 1 / 1 |
| Deadlift | 2 | 2 / 2 | 2 | 2 / 2 |
| Portrait squat | 4 | 4 / 4 | 4 | 0 / 0 |

All ten approximate upper-end windows had a matching observed closed ascent; one extra early squat movement was detected, and only four of nine visually complete motion candidates were supported as complete by the strict phase analysis. The portrait squat had 104 missing bar frames and four separate ascents but no uninterrupted complete cycle. This is a limitation, not an estimate of true rep count or independently validated accuracy. The audit does not have pose observations or sensor measurements. Raw footage, positional labels and tracks are not committed.

Aggregate-only audit: `docs/set-phase-public-development-18-0.json` in the Judge directory. Reproduction: `node scripts/audit-set-phase-public.mjs development-dir development-reference.json vertical-dir vertical-reference.json output.json`, using the same local inputs as 17.0.

## Verification

Regression tests cover full and continuous cycles, interruption by missing/provisional frames, manual checkpoints and time gaps, incomplete ascents, deadlift lower-start conditions, no-motion traces, same-video continuous pose observations and source isolation. UI tests cover automatic report refresh, bilingual display, and resetting on lift change. A fifth phone-layout browser smoke test checks demo timings, export, no external requests and responsive table. Remote CI is the authoritative browser run.
