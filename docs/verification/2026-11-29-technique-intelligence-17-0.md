# Technique Intelligence 17.0 — full-set Plate Memory recovery

Continuing 16.0: Smart Hub 5.0 stopped at 3.77 s of the 7.1 s squat development recording. A fixed initial template was inadequate after changing appearance despite visible plate contours. The new opt-in 6.0 mode preserves 5.0 on ordinary frames, and adds recovery based on observed earlier appearances instead of continually adapting a template.

## Implemented

- Up to nine immutable image anchors from strong direct transformed observations in the uninterrupted prefix, spatially and temporally separated. Memory freezes at the first loss or recovery. No recovered frame becomes a new memory anchor. No raw image/template is exported.
- Approximate seed-relative elliptical plate contour evidence is fitted independently; recovery matches three appearance bands and verifies the candidate's plate contour relative to the selected hub. The measured position is the observed image feature, not an inferred ellipse center. Bounded motion search, four consecutive confirmations, and a wider ambiguity guard before re-entering the eligible stream. Competing candidates or saturated shortlist latch uncertainty. Separate segments and no gap filling.
- The original affine recovery remains available during loss; a competing memory candidate with incompatible position withholds rather than resolves identity. After memory recovery a fresh affine tracker is started from the confirmed visual location. At most three memory recoveries per recording; bounded gap time. Default and all existing modes remain unchanged.
- Optional same-recording local pose check compares bar and wrist endpoint displacements. Bilateral measured contradiction may withhold a memory candidate. Missing or single-sided opposition is not a veto; pose never selects or invents a candidate. Tests use generated pose evidence only.
- Bilingual full-set review, memory/pose provenance in local benchmark trace, and mode-specific export. Half-speed analysis with original media timestamps.

## Real-video comparison (approximate developer visual labels)

Development sources reused from 16.0: FitnessScape, *Half Rack Workout*, 19 March 2025, Creative Commons Attribution; [squat](https://commons.wikimedia.org/wiki/File:Squat_-_exercise_demonstration_video.webm), [bench](https://commons.wikimedia.org/wiki/File:Bench_press_-_exercise_demonstration_video.webm), [deadlift](https://commons.wikimedia.org/wiki/File:Deadlift_-_exercise_demonstration_video.webm). Same exact decoded frames and seeds as 16.0 (320×180, 30 Hz). Approximate hub labels at fixed 1-second timestamps. The development algorithm was adjusted using the squat clip; not independent accuracy evidence.

Additional previously unseen evaluation clip: Your Move, *Barbell back squat exercise demonstration*, July 2026, [Wikimedia Commons, CC BY-SA 4.0](https://commons.wikimedia.org/wiki/File:Barbell_back_squat_exercise_demonstration.webm). Different athlete, outfit, green plates, portrait camera and studio. Evaluated after the memory-recovery algorithm was fixed; right near-hub marked approximately at preselected 2-second timestamps before either tracker was run on that clip. Decoded 180×320, 30 Hz. The same seed and 2%-of-image-diagonal threshold used in both modes. Neither set has independently verified human labels or real pose-model corroboration; coverage is not continuous ground-truth accuracy.

| Clip | Eligible frames 5.0 → 6.0 | Correct sampled positions excluding manual seed 5.0 → 6.0 |
|---|---:|---:|
| Development squat | 84 → 210 / 213 | 2/7 → 7/7 |
| Development bench | 213 → 213 / 213 | 7/7 → 7/7 |
| Development deadlift | 192 → 192 / 192 | 6/6 → 6/6 |
| Previously unseen squat | 26 → 316 / 420 | 0/6 → 5/6 |

Development total: 489 → 615 eligible of 618 post-seed frames, 15/20 → 20/20 correct sampled positions excluding seeds. All three development videos reached the end in 6.0; only three missing frames in development squat were withheld rather than filled. The new clip reached the end with 104 unmeasured frames and one missing sampled label. No incorrect eligible sampled positions in either mode on these four videos, but unlabelled frames are not verified. The memory variant is still experimental, not a competition judge or independent validation. No production, user data or load changes.

The aggregate-only result is `docs/plate-memory-public-development-17-0.json` in the Judge directory. Reproduction script `audit-plate-memory-public.mjs` accepts original development and new-clip `.rgba` files (`ffmpeg -i clip.webm -vf fps=30,scale=WIDTH:HEIGHT,format=rgba -f rawvideo -`) plus local private reference JSON files (`{"squat":{"seedAt":0,"labels":[[seconds,x,y],...]}}`). The source media, individual labels and frame traces are not committed.

## Verification

218/218 local regression tests and offline build passed, including real algorithm engineering test on a generated sequence with changed appearance, controlled competing-plate and pose-veto cases, preserved 5.0 recovery, same-file model eligibility, bilingual UI reset and provenance tests. A fourth phone-layout browser smoke test using a generated clip was added; remote outcome must be checked separately. Real pose inference is not independently validated in this release.
