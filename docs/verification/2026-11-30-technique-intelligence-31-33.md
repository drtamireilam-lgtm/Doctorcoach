# Technique Intelligence 31–33 — real-video development evidence and release gates

## Real development replay

Same user-provided front-oblique squat clip, same manually seeded left visible hub at 4.5 seconds; same exact source, 30 Hz, 15 approximate visually labeled sample times covering 4.5–18.5 s. Reference locations were read from source images during development, not independently/blindly annotated by an external human; the sample set was already used in development. Do not promote these results to held-out accuracy.

| Method | Accepted image samples | In 2% image-diagonal tolerance / 15 | Outside tolerance | Withheld | Complete cycles |
|---|---:|---:|---:|---:|---:|
| Plate memory | 38 | 2 | 0 | 13 | 0 |
| Grayscale adaptive | 438 | 12 | 3 | 0 | 0 |
| Contour + independent actual image witness | 361 | 13 | 0 | 2 | 0 |

The new method rejects the grayscale feature drift seen during squat ascent; the 13/15 end-to-end development score is better than both comparators, but no complete cycle is corroborated. All accepted locations remain projected image observations. The seed is included in the visual sample set. Source, raw traces, approximate labels, and identifying data remain local.

The aggregate local exploratory replay compares four existing private clips across all three lifts. Mixed earlier modes were retained where the new tracker was not applied: squat 18/23, bench 11/18, deadlift 9/9 of approximate visible checkpoints within the fixed 2% tolerance. The deadlift clip primarily shows setup and must not be treated as a validated deadlift repetition test. Only the front-oblique squat clip has an exploratory complete-cycle reference; it is missed. No independently labeled hold-out clips or representative occlusion labels are available in this replay.

## Acceptance infrastructure

- Exact source SHA, clip dimensions, lift, unique recording ID, declared athlete groups, development/held-out isolation, no duplicate source, separately attributed labels.
- Local phase annotation controls capture three chronological reference boundaries without model exposure (deadlift start/ascent start are identical). Negative clips with zero cycles may be exported. One-to-one ordered matching requires all cycle boundaries within 0.35 s; incomplete candidates cannot be credited.
- Proposed fixed minimum per lift: 10 held-out clips, three athlete groups, 100 visible labels, 20 full cycles, exhaustive cycle references for each clip; 95% visible point success, at least 90% cycle recall and 95% precision, and no eligible observations on labeled absent/obscured frames. These are development acceptance targets, not already achieved or proof of anatomical identity. Actual coach review, representative phone performance, and official judging validation are separate.
- The suite reports no release readiness when independent evidence is absent. 343/343 automated local tests passed; new decoded-video browser smoke is included in CI. No production deployment or merge.
