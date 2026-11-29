# Technique Intelligence 21.0 — Adaptive Pose Recovery

## Implementation
- Standard five-per-second observations at max-side 512 select the body side by measured availability before a retry is considered. The adaptive planner targets unavailable original samples and intervals no longer than 0.25 s that contain missing measurements or fast movement (30° angular change or 0.06 projected image-height displacement). Ten-per-second midpoint requests and same-time retries use max-side 768, capped at 240 requests.
- Valid original observations and original multi-person barriers are preserved. A same-time retry must be measured for the selected side, time compatible (8 ms selection tolerance), and geometrically compatible with at least one nearby original anchor (additional available anchors must also agree); a chain of recovered observations is not a source of anchors. New unavailable or ambiguous midpoint observations remain barriers. No inferred pose, interpolation, cross-frame landmark assembly, side switching for a better count, or calculated velocity over missing measurements.
- Bilingual same-recording control supports reuse of the last completed baseline, cancellation without merging partial retries, and evidence export. The advanced fusion method uses the original selected side while adaptive results are active. No legal depth, lockout, identity or competition judgment.

## Actual native model development audit
Reused the identical four CC-licensed clips, seeds and approximate pre-existing visual windows described in [20.0](2026-11-29-technique-intelligence-20-0.md), using the verified pinned Lite model and MediaPipe Python 0.10.32 IMAGE CPU. Same source hash, model digest, runtime and sample rates checked. The full alternate pass at 10 Hz/max-side 768 was precomputed for reproducibility, but only the individually planned observations were consumed. The browser runs only the requests; this is not a measured mobile performance benchmark.

| Clip | Base observations | Originally unavailable | Recovered original | Additional usable | Body candidates 20→21 | Fused candidates 20→21 |
|---|---:|---:|---:|---:|---:|---:|
| Landscape squat | 36 | 10 | 7 | 14 | 0→0 | 1→1 |
| Landscape bench | 36 | 4 | 2 | 11 | 1→1 | 1→1 |
| Landscape deadlift | 37 | 0 | 0 | 0 | 2→2 | 2→2 |
| Portrait squat | 70 | 0 | 0 | 9 | 4→4 | 1→1 |
| **Total** | **179** | **14** | **9** | **34** | **7→7** | **5→5** |

Of 14 initially unavailable selected-side observations, 9 returned with actual compatible model measurements (64.3% recovery). Usable observed measurements increased from 165 to 208 on the four clips. 59 requests were planned and attempted: 14 same-time retries and 45 midpoint samples, 34 of which were usable. 5 original failures and 11 new midpoint failures remain; no gaps were imputed. Longest contiguous fixed-side observation durations increased 2.2→2.5 s in landscape squat and 5.2→5.5 s in landscape bench, but splitting on additional failures can increase the number of runs. The full 10 Hz pass contains 356 samples; app-equivalent request count is 179+59=238, rather than 179 plus a second entire pass. No actual speed/energy comparison was measured. Body and fused candidate counts did not improve; all five fused candidates still matched approximate upper-window labels. This is evidence of recovered observations, not independent accuracy or rep-count improvement. Landscape squat remains incomplete; no thresholds changed to force a higher count.

Aggregate-only report: `docs/adaptive-pose-public-development-21-0.json` under Judge. Reproduce 512/5 Hz and 768/10 Hz outputs with the updated native extraction CLI, then use `node scripts/audit-adaptive-pose-public.mjs INPUT BASE_POSES RETRY_POSES DEV_SEEDS PORTRAIT_SEEDS OUTPUT`. No clips, landmark traces or individual reference labels committed.

## Verification
Engineering tests demonstrate a same-time observed retry restoring a known generated cycle, strict handling of ambiguity, failed/off-time/incompatible attempts, bounded planning, no imputation, and fixed-side continuity. UI test uses mocked model observations and exercises the actual asynchronous adaptive action, baseline reuse, selected timestamps/size and reset. Eighth mobile smoke checks localized controls and no-video/synthetic isolation; actual public pose inference was native CPU, not browser. Remote CI recorded in PR #119.
