# Bench press evidence review — December 2026 (development LAB)

Rule source: IPF Technical Rulebook v3 effective 1 March 2026, sections 4.2 and 4.2.1 (pp. 22–24); https://www.powerlifting.sport/fileadmin/ipf/data/rules/technical-rules/english/2026_IPF_Technical_Rulebook__effective_01_March_2026__v3.pdf

The IPF requires the underside of each elbow to reach the height of or lower than its respective shoulder top, bar contact with chest/abdominal area, motionlessness before the chief referee's Press signal, and locked elbows at finish. There is no fixed legal number of pause seconds. Other faults and referee commands remain separate manual criteria. The app is a training/review prototype and never an official referee.

## Development changes
- Four required bench rows: contact, bilateral elbow depth, pause, finish elbow extension. A user-reviewed white light is withheld without all four and explicit all-criteria confirmation. An estimate cannot produce an official or reviewed pass.
- Per-rep, local-only paused-frame capture with two shoulder reference lines and two elbow surface dots (as available). Confirmation requires bottom, level camera, and visible same-side surfaces; one confirmed shallow side produces a depth fail, both sides needed for pass, near-boundary/hidden side stays unknown. The picture is a static reference frame, not automatic anatomical tracking. Saved marks are scoped to selected rep; a different frame/rep cannot silently inherit them.
- Existing compatible bar-track samples can report the time span in a narrow image-position band around a bracketed bottom. A missing, ambiguous, provisional or interrupted trace withholds the interval. This is **not** a chest-contact or official pause/Press verdict. Only manual review can decide the pause row.
- A non-judging image-plane torso context was added for offline research; it does not automatically discard a rep.

## Executed real footage integration
9 actual clips across 453 pose frames, 3 flat bench sources and 6 control clips (including incline press, curls, pulldown, squat, deadlift; some controls share the same source video). Existing pose motion logic produced a candidate in 1/3 flat-bench clips and 1/6 controls. In the latter case (pulldown), the new torso context identified an upright image-plane torso; the bench candidate showed a horizontal image-plane torso. The competition footage contained multiple people/obstructions; it produced no reliable bench candidate. No official judging accuracy or model-training uplift can be established from these cases.

A clear bench demo (FitnessScape) yielded one motion candidate at 1.6–4.6 s with bottom at 3.4 s. A manually seeded hub patch was tracked at 0.1 s increments, and all 31 sampled points were visually checked by a single reviewer against the visible bar hub. At 720×405 the sampled y positions near the bottom were 155, 156, 155 pixels, giving a 0.20 s interval within the chosen image band (3.3–3.5 s). This is image-plane near-stillness, not independently validated physical stillness, chest contact, or IPF ruling. The other shoulder/elbow pair was obscured; bilateral depth remains unresolved.

Sources:
- FitnessScape (CC BY 3.0), https://commons.wikimedia.org/wiki/File:Bench_press_-_exercise_demonstration_video.webm
- Yakiv Goldenberg (CC BY-SA 4.0), https://commons.wikimedia.org/wiki/File:Goldenberg_bench_press_world_record_156kg_2020.webm ; competition footage from 2020, not current IPF ground truth; slice 38–53 s.
- FitnessScape (CC BY 3.0), https://commons.wikimedia.org/wiki/File:Using_a_Power_Rack_in_bodybuilding,_powerlifting,_strength_training,_resistance_exercise.webm ; flat bench slice 102.5–112.5 s; controls 35–44, 72–81, 144–153, 114–124 s.
- Already acquired licensed squat and deadlift demos as additional controls.

Reproduce with local source clips and pinned pose traces:
```sh
python scripts/batch-pose.py manifest.json --model model.task --out run
node scripts/bench-research-evaluate.mjs run/manifest-local.json report.json
node --test tests/*.test.mjs
npm run build
```
Optional barTrace points require a manually validated same-bar trajectory, metricEligible flag, and relative timestamp alignment. No source media, raw landmarks or user video committed. Annotated FitnessScape review clip attribution: FitnessScape, CC BY 3.0 https://creativecommons.org/licenses/by/3.0/ ; modified with overlays, sampling and freeze frame.

Verification: 47 Node tests passed; build passed; DOM smoke exercised four rows, one-sided unresolved, bilateral evidence save, rep scoping and white-light gate using synthetic clicks. Existing real-browser smoke script extended for the bench panel; local browser executable is unavailable, so it was not run locally. Production app unchanged.
