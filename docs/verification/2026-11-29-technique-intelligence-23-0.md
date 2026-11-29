# Technique Intelligence 23.0 — Dual-Side Pose Analysis

## Implementation
- Independently run the 20.0 observed-turning-point analyzer on two continuous, distinct body sides. A mutually unique compatible overlap (ascent bottom/end within 0.45 s, descent start within 0.65 s where applicable, observed ascent overlap) becomes one candidate. Whole boundaries and angle excursion come from one preferred side, selected from coverage or the prior adaptive side; no constructed cross-side chain or averaged phase geometry.
- Disjoint complete single-side candidates are separate unless continuous opposite-side observations show contrary direction. A many-to-one, overlapping timing disagreement, or observed contrary motion is unresolved. Partial evidence never increases the full count. Existing strict bar-fusion count remains independent.
- A 21/22 validated-side recovery is not accepted as measured evidence on the other side; use the same recording's original baseline stream for that side, including any later observed multi-person barriers. Wrist witnesses for gap fusion use the actual selected side stream. Export and bilingual UI show left/right counts, bilateral vs single-side evidence, conflicts and projected angle-excursion/timing differences, not anatomical symmetry or official judging.
- Synthetic complementary-side fixture: two complete events on each individual side, one bilateral overlap and two single-side events = three unique candidates (2→3 for each lift vs single-side selection), not four. One supported bar gap and one pose-only candidate remain separated; no missing speed inferred.

## Replayed four development clips
Identical 22.0 source/video/crop-plan hashes, baseline 5 Hz and selected-side adaptive measurements; other-side original full-frame baseline. Native MediaPipe Python 0.10.32, pinned Lite model, same bar seeds and windows. No new thresholds fitted to these clips.

| Clip | Left complete | Right complete | Unique bilateral | Unique single-side | Combined bar evidence 22→23 |
|---|---:|---:|---:|---:|---:|
| Landscape squat | 0 | 0 | 0 | 0 | 1→1 |
| Landscape bench | 1 | 0 | 0 | 1 | 1→1 |
| Landscape deadlift | 0 | 2 | 0 | 2 | 2→2 |
| Portrait squat | 4 | 4 | 4 | 0 | 1→1 |
| Total | 5 | 6 | 4 | 3 | 5→5 |

Seven body candidates remain seven; four now have bilateral timing support. Counts do not exceed the five existing bar-supported candidates; no claim of a new fully recovered candidate in the reused clips.

## Expanded context study — six additional clips/excerpts
Four newly acquired public videos; contact sheets reviewed before output. No bar seed in expanded contexts, so no new bar evidence claimed. Only the squat-and-frontal-raise video has six manually preselected approximate upper-end windows; edited/partial/variant footage is not a gold-standard positive or negative repetition reference. All inference actual, 5 Hz native same pinned model, exact excerpt hash verified. Six excerpts, 477 sampled observations.

| Context | Samples | Complete body 22→23 | Bilateral | Combined bar evidence |
|---|---:|---:|---:|---:|
| Bodyweight instructional montage | 263 | 0→0 | 0 | 0 |
| Squat with frontal raise (not a barbell lift) | 141 | 6→6 | 0 | 0 |
| Single-leg squat variant | 39 | 0→0 | 0 | 0 |
| Crowded competition deadlift (partial) | 11 | 0→0 | 0 | 0 |
| Crowded competition bench (partial) | 12 | 0→0 | 0 | 0 |
| Crowded competition squat (partial) | 11 | 0→0 | 0 | 0 |

Six body-motion candidates in the squat-and-raise clip match all six preselected approximate visual windows, but these are not powerlifting reps. The three real competition excerpts include visible spotters/bystanders; the model returned **zero multi-person samples** in those excerpts despite the visibly crowded scene (and some samples lacked pose entirely). No complete candidate or bar evidence was emitted, but the person-count gate itself is not validated; athlete isolation and scene-cut handling are unresolved. Do not infer genuine single-person identity or judging readiness.

### Sources (analysis only, not redistributed)
- CRiles23, *Squats Wikipedia*, CC BY-SA 3.0: https://commons.wikimedia.org/wiki/File:Squats_Wikipedia.webm
- Taco Fleur / Cavemantraining, *Squat and Frontal Raise*, CC BY-SA 4.0: https://commons.wikimedia.org/wiki/File:Squat_and_Frontal_Raise.webm
- RickyBennison, *Basic single leg squat*, CC BY-SA 4.0: https://commons.wikimedia.org/wiki/File:Basic_single_leg_squat.webm
- U.S. Air Force video by Austin Smith and Dylan Kaericher, *WPAFB Powerlifting Competition 2026*, DVIDS (public domain, DVIDS usage terms apply): https://www.dvidshub.net/video/995031/wpafb-powerlifting-competition-2026. Source positions 10.5–12.8 s deadlift, 20.5–22.8 s bench and 61.0–63.3 s squat, all intentionally short/partial crowded scenes; excerpts resized to 960-pixel width and re-encoded for model input. No athlete identification.
- Four reused sources credited in [17.0](2026-11-29-technique-intelligence-17-0.md) and [22.0](2026-11-29-technique-intelligence-22-0.md).

Aggregate-only audit `docs/dual-side-public-development-23-0.json` under Judge. Reproduce with `node scripts/audit-dual-side-public.mjs CLIPS BASE_POSES RETRY_POSES PLANS CROP_RESULTS DEV_SEEDS PORTRAIT_SEEDS NEW_CLIPS NEW_POSES OUTPUT`; names and source excerpts are in the script, pose extraction as in 20.0/22.0. Raw media, landmarks, individual labels, and source hashes are not committed.

## Verification
Tests cover one-to-one and complementary-side evidence across all lifts, ambiguous overlaps, timing mismatch, actual opposite-direction veto, original-side stream provenance and ambiguity inheritance, source isolation, bilingual UI and export. Tenth phone-layout smoke checks the complementary-side demo, side provenance and reset; actual native public audit is not a browser benchmark. CI results recorded on PR #119.
