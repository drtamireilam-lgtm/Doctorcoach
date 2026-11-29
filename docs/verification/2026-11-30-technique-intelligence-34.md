# Technique Intelligence 34 — reviewer workflow and release blockers

## Improvements

- Duration-only uniform midpoint plan; up to 12 fixed timestamps, identical for the same recording metadata, no tracker-driven selection. A mobile reviewer can jump to each planned timestamp and export the complete set. Required visibility categories include uncertain, absent and obscured.
- Held-out input must contain the complete planned-reference schema and all timestamps; the first eligible trace sample and manual restart frames are withheld for evaluation. Manually selected locations are not automatic tracking successes.
- Complete-cycle reference export remains separate and requires review before model exposure. Both outputs share the recording SHA.
- Unit and UI integration tests cover plan completeness, held-out rejection for cherry-picking, seed exclusion, source isolation and immediate post-exposure lockout. The mobile smoke checks both exports and contour mode on actually decoded generated video.

## Real development replays on additional clips

The contour mode is intentionally narrow and rejected the original seed on the other squat, bench, and deadlift clip because no unique red silhouette meeting the seed conditions was found. This is not an acceptable replacement for general tracking. Preserve earlier modes. The following same-seed approximate visual checks are exploratory, not independent:

| Clip | Plate memory within tolerance | Grayscale adaptive within tolerance | Contour |
|---|---:|---:|---|
| Side squat | 5/8 | 6/8 | Seed rejected |
| Bench | 11/18 | 6/18 | Seed rejected |
| Deadlift setup | 9/9 | 9/9 | Seed rejected |

The front-oblique squat contour results remain 13/15 as described in 31–33. No full cycle there. Do not infer legal lifting outcomes.

## Candidate external references (not ingested or counted as holdout)

- RepCount: [dataset page](https://svip-lab.github.io/dataset/RepCount_dataset.html), fine-grained repetition interval annotations, useful for a separate counting benchmark on supported exercise types; not same-hub position labels or this protocol's three boundaries.
- MyDeadlift: [DOI 10.17632/w5prmmxyt9.1](https://doi.org/10.17632/w5prmmxyt9.1), published single-repetition videos and angle data; used in earlier development, not an untouched held-out set.
- CFRep: [repository](https://github.com/lc-leonardo/CFRep), labeled functional-fitness repetition videos; different rule definitions and not same-hub annotations.

Independent same-hub labels and full phase boundaries from new, athlete-isolated recordings across the three lifts, physical phone performance measurements and actual coach usability acceptance remain missing. The release evaluator intentionally reports no readiness even though development software tests pass. A separate externally labeled set is required to make a credible release decision; no automated source-derived or synthetic substitute is represented as independent evidence.
