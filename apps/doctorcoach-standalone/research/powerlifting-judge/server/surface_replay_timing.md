# Motion replay experiment (3.25)

Run locally with an original file and an unused private output path.

    python3 server/surface_replay_timing.py LOCAL_VIDEO PRIVATE_REPLAY.json

After automatic window selection, decode every source frame between the first
and last sparse sample. Check all nine original RGB identities. Compare pairs
of grayscale images around each potential replay cue within 200 ms of the
coarse reversal. Compare the full frame and a fixed central area at three
temporal scales. Require a distinct interior minimum in every comparison,
at least four agreeing frame indices and at most one frame between extremes.
Irregular or insufficient samples, weak motion, plateaus and conflicting
results can yield no cue. Thresholds are exploratory. Camera motion, a pause
without reversal, a moving spotter or plate motion can bias the result.

This command only chooses replay timing. The central region measures image
change and does not locate the athlete. A cue is not a squat classification,
an anatomical bottom, or an input to landmark evaluation. No change to the
app, automatic depth assessment, manual pause controls or release gate.
Do not pass user video, extracted frames or private output to CI.

## Optional automatic replay zoom (3.26)

    python3 server/surface_replay_timing.py LOCAL_VIDEO PRIVATE_REPLAY.json --auto-zoom

The original command keeps its 3.25 schema and cues. The option selects a
private zoom report with one inset decision per window. Two pairs of frames
around each cue are compared with the same cue frame. Use only changes seen
on both sides of the cue to estimate the lower active region. If the two
regions disagree, the context is incomplete or the portrait view is
unsupported, return no crop. When the frame is unavailable, skip the inset.
No interpolation or hidden point inference.

For preview, pass the exact decoded RGB image, its presentation index and
the corresponding window to surface_replay_zoom.render_inset. Show the
returned brightened RGB patch separately from the source view. None means
omit the inset. The function checks the source and crop digests before
rendering. Its magnification is relative to the source's displayed width.
The moving area can include plates, racks and other people or cover an
occlusion. This is framing only. It never establishes visibility, identity,
depth, a landmark, or whether the motion is a squat. No deployment.

## Optional visual interference warnings (3.27)

    python3 server/surface_replay_timing.py LOCAL_VIDEO PRIVATE_REPORT.json --check-obstructions

This option includes automatic framing and a screen record per window.
It tests for substantial overlap by a circular red, yellow or blue region in
the lower part of the crop, or for a long straight neutral strip with contrast
on both edges. Warnings are tentative. A similar background feature can
trigger one, while a dark, clipped or oblique plate may be missed. The screen
cannot establish which object is in front, authenticate a body surface or
award depth. A negative result stays unverified. No cue means no inset.
replay_caption checks the warning again against the source before rendering.
Render it on the selected frame only. No model is needed for this check.

## Neighboring frame comparison (3.28)

    python3 server/surface_replay_timing.py LOCAL_VIDEO PRIVATE_REPORT.json --neighbors

Includes the zoom and obstruction screens. Inspect all presentation timestamps
within 100 ms of the original cue, using the same fixed crop. The cue is never
replaced. Summarize repeated warnings, intermittent warnings or unverified
visibility. Missing coverage, discontinuous timestamps or no crop cannot
create a comparison. An equipment warning does not establish occlusion of a
specific point. No warning is not evidence that a landmark is visible.

Call surface_replay_neighbors.comparison with the original decoded frame map,
the source timestamps and the window. It rechecks stored evidence and returns
the first, selected and last RGB patch with exact timestamps, or an empty
list. Display in chronological order. Do not copy geometry between frames,
treat one frame as a label for another or use time samples as independent
clips. Only generic code and synthetic tests belong in Git.
