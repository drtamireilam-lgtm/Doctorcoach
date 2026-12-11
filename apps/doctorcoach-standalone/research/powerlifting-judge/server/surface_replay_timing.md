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
