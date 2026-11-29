# Technique Intelligence 25.0 — advanced spatial athlete lock

Independent person localization with the pinned Google MediaPipe EfficientDet-Lite0 int8 (4,602,795 bytes), then two separate same-frame pose crops around a unique detector box. Detector and pose assets are hash-verified and served same-origin only in the isolated motion LAB. Old region mode remains available. The new mode withholds overlapping competitors, inconsistent crops and invalid box motion; scene cuts and long gaps require reselection. No identity claim, no missing coordinates or automatic reacquisition.

## Native development observations

Same four public clips and initial region selections as 24.0. Native MediaPipe Python 0.10.32 CPU, 5 Hz. See `apps/doctorcoach-standalone/research/powerlifting-judge/docs/athlete-lock-public-development-25-0.json`.

| Observations | Clear squat | Competition squat | Competition bench | Competition deadlift |
|---|---:|---:|---:|---:|
| Samples | 70 | 11 | 12 | 11 |
| Person model reported >1 detection | 0 | 11 | 12 | 6 |
| Pose model reported >1 full-frame pose | 0 | 0 | 0 | 0 |
| Accepted continuous locked samples | 70 | 0 | 0 | 0 |
| Maximum reported person detections | 1 | 6 | 6 | 5 |

The clean clip has four body candidates and two bar-supported candidates (previous scope mode: four body, one bar-supported). This change is not a demonstrated accuracy improvement. Crowded partial clips all stop conservatively at first observation; there is no successful competition target lock claim. The model counts are not human-annotated person counts. No official judgment, independent held-out validation, biometric tracking, or measured browser inference latency. Raw media, boxes, poses and crop plans are not committed.

## Next

Evaluate clearly visible athletes at competition distance with independently annotated target boxes and occlusion intervals; improve continuity without weakening competitor or scene-change barriers. Native and browser runtime parity should be tested with real model assets on handheld hardware.
