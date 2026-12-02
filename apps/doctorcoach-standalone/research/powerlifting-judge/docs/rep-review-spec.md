# DoctorCoach Judge — per-rep competition-style review

Design approved in the 1 Dec 2026 conversation. Keep the UI simple. Each detected or manually added rep has its own result lamp and failure-reason cards. White: user-confirmed pass after review of all relevant criteria. Red: at least one user-confirmed fault or confirmed surface-depth failure. Grey: insufficient/unconfirmed evidence, including pose-only estimates. Do not infer a referee command from video or issue official judgements. Optional command review allows a user to indicate missed commands, including Rack. Export only local rep results, no raw video.

## Squat depth visual reference
- Green horizontal line through the manually identified superior knee/patella surface, on the same visible side.
- Red hip-crease marker moves in both image dimensions, back as the pelvis moves posteriorly and forward as it returns. It is not the femoral head. The owner supplied video demonstrations, stored privately; do not commit them.
- Optional playback interpolates both coordinates only between nearby manual keyframes (at most 0.6 seconds apart). Dashed line/hollow marker indicate a playback estimate; no extrapolation or formal verdict from interpolation.
- Cyan projected femur axis joins estimated hip and knee centers of the selected side, with downward image vertical as reference. Parallel = 90°, hip center below knee center = angle <90°, hip center above knee center = angle >90°. Near-parallel estimate is not a conclusive depth judgement. Level camera and visible side landmarks are required for a meaningful comparison. No identity, anatomical or international judging accuracy claims.

## IPF colors
Source: IPF Technical Rulebook v3, effective 1 March 2026, sections 2.8–2.9, pages 10–12. https://www.powerlifting.sport/fileadmin/ipf/data/rules/technical-rules/english/2026_IPF_Technical_Rulebook__effective_01_March_2026__v3.pdf
White/red are the result lights. Red/blue/yellow are distinct fault categories.
Squat: red = insufficient depth; blue = start/finish upright knee lock, double bounce or downward reversal; yellow = missed command, disallowed foot movement, assistance, incomplete lift and other applicable technical errors. Bench/deadlift have their own mapping. These are selected review reasons, not an exhaustive replacement for the rulebook. Commands are optional for training; no invented violations. Do not present an angle estimate alone as a pass/fail.
