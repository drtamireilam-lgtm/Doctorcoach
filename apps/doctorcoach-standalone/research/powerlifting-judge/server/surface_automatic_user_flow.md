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
