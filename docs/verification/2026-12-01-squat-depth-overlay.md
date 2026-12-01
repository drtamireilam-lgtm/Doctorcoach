# Squat depth review — 1 December 2026

Development-only checkpoint. The visible superior patella defines a horizontal green reference line; the user marks the ipsilateral hip crease as a red dot. Positive vertical image difference means the dot is below the line. This is a surface-marker comparison, not official adjudication. Confirm same-side visibility, side-view and level floor; missing evidence and boundary cases remain indeterminate. Pose analysis can propose bottom times, not automatically localize surface landmarks.

- Local video stays on device; review markers are scoped to paused frames and reset on source changes.
- Fine seek controls move 0.1 seconds without pretending to know variable video frame rate; time is displayed to milliseconds.
- Explicit marking mode uses an overlay hit target so native video controls or other tracking modes do not intercept landmark selection. Cancellation and Escape exit marking mode.
- Hebrew and English controls, exact image-pixel and normalized-height difference, return to saved frame.
- Local validation: 26/26 available unit tests pass; standalone HTML build and bundled JS syntax check pass.
- Browser smoke test covers mobile widths 320 and 390, desktop 1280, actual overlay clicks, marker geometry, fine seeking, restored review, uncertainty and playback. Local browser could not launch because its executable was absent. CI is configured to execute the smoke test using a synthetic video.
- No production deployment or claim of automatic anatomical landmark accuracy; independent mobile-device and real-video validation remain required.
