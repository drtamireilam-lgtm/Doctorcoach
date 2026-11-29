# Technique Intelligence 24.0 — Athlete region and scene isolation

## Implementation
- Manual rectangle marked at a single paused local frame, explicit user-selected spatial region, not identity recognition. Full-frame 512 and independently cropped 640 model observations at 5 Hz; crop coordinates mapped to the original image. A unique matching full-frame torso witness inside region required; other detected people outside may be excluded, extra detections inside or unresolved full poses block the result. Both measurements must agree on common torso points, centroid and projected size.
- A 32×18 RGB image signature with 64-bin color histogram detects possible large scene/camera discontinuity, with conservative threshold refined on development footage. Stop *before* the suspect next shot; do not follow an athlete into another scene. After an unanchored initial observation, a long (>0.4 s) loss, a projected torso jump/scale change or a time discontinuity, stop and require reselection. Short missing samples remain explicit barriers. Scene signatures and raw landmark points are not exported.
- Scope control, visible region, localized stop reason and evidence export. Scoped fusion only consumes bar frames through the last eligible target observation and with a nearby eligible target sample; no automatic bar-to-person identity. Existing unscoped review remains separate. Model may miss people; scope and full-frame/crop agreement are not proof of complete person detection or verified identity.

## Actual public-video development audit
Pinned MediaPipe Lite model, native Python 0.10.32 IMAGE CPU; actual source-frame and crop inferences, same exact video SHA, region selected visually on initial frames before scoped inference. Clear portrait squat reused from v17; three crowded partial competition excerpts previously collected in v23. For the latter, the initial manually selected region was around the intended visible athlete, but isolated model inference did not establish a compatible full-frame witness. No independent identity or legal rep labels.

| Context | Source samples | Per-frame compatible region observations (if independently tried) | Accepted in continuous scoped session | Body candidates |
|---|---:|---:|---:|---:|
| Clean portrait squat | 70 | 70 | 70 | 4 |
| Crowded partial competition deadlift | 11 | 2 | 0 | 0 |
| Crowded partial competition bench | 12 | 1 | 0 | 0 |
| Crowded partial competition squat | 11 | 0 | 0 | 0 |

All three competition sessions stopped on the first observation, requiring reselection; the independent per-frame diagnostic matches later in two excerpts did **not** authorize reacquisition. All three competition excerpts had zero full-frame multi-person reports in this native run despite visibly crowded scenes. The new scope guard withholds instead of pretending this is a verified single-person video. Clear portrait squat retained four body candidates and one scoped fused bar-evidence candidate. No bar seed for competition excerpts, no claim of recovered competitive reps.

## Scene discontinuity development review
- Full 95-second DVIDS competition montage sampled at 5 Hz: 477 frames, 42 **possible scene/camera discontinuity** flags. The threshold was refined on this montage, not held-out.
- Six approximate manually observed transition windows identified from contact sheets each contain at least one flag. The other 36+ flags were not individually annotated; do not report precision, recall, or an exact cut count.
- Clear 14-second portrait squat, 70 samples: zero discontinuity flags.
- Rapid pans, lighting changes or cuts may all trigger a conservative stop. A small or same-color cut may be missed. No verified identity, federation judging or automatic load decision.

Sources: U.S. Air Force video by Austin Smith and Dylan Kaericher, *WPAFB Powerlifting Competition 2026*, DVIDS, public domain (usage terms apply), https://www.dvidshub.net/video/995031/wpafb-powerlifting-competition-2026; the three same excerpts and source times as [23.0](2026-11-29-technique-intelligence-23-0.md). Clear portrait clip: Your Move, CC BY-SA 4.0, source credited in [17.0](2026-11-29-technique-intelligence-17-0.md). No media redistributed.

Aggregate-only audit `docs/athlete-scope-public-development-24-0.json` under Judge. Reproduce with `python scripts/extract-athlete-scope.py CLIPS REGIONS OBSERVATIONS`, then `node scripts/audit-athlete-scope-public.mjs CLIPS REGIONS OBSERVATIONS COMPETITION_SOURCE PORTRAIT_SEEDS OUTPUT`. Local REGIONS is a JSON mapping from clip stem to `{extension,lift,a:{x,y},b:{x,y}}` normalized manually chosen initial rectangle corners; exact observed source and selected rectangle are checked. Four original clip names: portrait-squat.webm, competition-deadlift.mp4, competition-bench.mp4, competition-squat.mp4. Region coordinates, raw images, landmark traces and signatures are local only.

## Verification
Engineering tests cover manual ROI validation, unique torso witness, inside vs outside extra person, ambiguous/missing/disagreeing crop, cut stop before the next shot, initial and prolonged loss, torso jump, time discontinuity and scoped bar-time withholding. UI tests exercise paired marking, real-shaped mock scan cut, scope provenance and reset. Eleventh phone-layout smoke uses actual generated local video rectangle marking, not external model inference. CI results recorded on PR #119.
