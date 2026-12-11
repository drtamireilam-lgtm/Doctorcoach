# Upload-only user flow (3.19, draft)

The product user must not select lift type or mark anatomical points after
uploading a video. The old simple-screen manual editor and lift-choice fallback
have been removed. Manual review tools and advanced research utilities are
not part of the default user flow. The default screen still starts scanning
on file selection, displays results without requiring another choice, and
offers video playback/export. When anatomy is not verified, the screen gives
a limitation and capture guidance rather than asking the user for corrections.
The joint-centre depth-proxy line, hip/knee dots, and depth-proxy check are no
longer presented as a depth assessment on the default screen. Ordinary
pose/skeleton displays remain explicitly labelled as joint-centre observations.

If the pose route produces no motion sequence, the same automatic pass scans
the established paired red components, dominant red side component, and
small far-yellow research component. A valid paired result retains its legacy
priority. If it fails, only one nonempty, coherent side scout may provide
timing-only windows; competing side scouts or overlapping/malformed windows
are withheld. Those rows are never classified as a lift or anatomical depth.
The timing-only guide uses their observed reversal and following motion
interval, not a verified lockout, and retains no official ruling.

Local private input-plan reuse test: five windows from an existing recording
were carried to five guide holds and half-speed following-motion steps without
manual selection. Synthetic upload-only simulated DOM tests cover absent
evidence and multiple automatic timing candidates. This is a draft UX/timing
improvement, not an anatomical validation or actual browser/mobile acceptance.
The CI browser smoke has been updated to exercise the upload-only contract.
No LAB/Production deployment, private images/labels, or local model weights
in Git/CI. The release gate remains closed.

## Optional frame adjustment (3.20, product decision)

Upload-only analysis remains the default. The user's later design decision
adds an **optional** manual image-plane measurement only when automatic timing
provides a valid squat candidate or an unresolved bar-motion candidate (the
latter is explicitly labelled "if this is a squat"). No editor exists for
missing/ambiguous timing, bench/deadlift, or verified anatomical results.
The user may open it at the automatically estimated paused checkpoint, place
the green horizontal reference at the visible upper knee surface, and place
the red point at the visible hip crease. Both are unset at first; dragging is
available after placement. No measurement appears until both are supplied.
The knee line moves vertically; the hip mark moves in two dimensions. A
side ruler is zeroed at the green line, with signed frame-height-percent ticks
and a bracket to the hip point. The signed vertical gap is shown in original
image pixels and percentage of frame height, not centimeters or an official
judgment. Positive means below; negative means above. A saved adjustment
belongs only to its paused candidate/frame and is discarded on new upload.
It is rendered at the corresponding guide freeze/export, never propagated
through the ascent or treated as automatically verified landmarks.

Synthetic tests cover one-upload timing, optional controls, above/level/below,
dragging both handles, per-repetition isolation, and no marks on other frames.
The real browser smoke uses synthetic media only. No deployment or approval
of anatomical accuracy is implied.
