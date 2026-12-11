# Private motion replay supplement (3.29–3.30)

Run from this directory with a local portrait video and a fresh private path.

    python3 surface_motion_cycles.py LOCAL_VIDEO PRIVATE_OUTPUT.json

This standalone research command keeps the original plate-based replay windows
and their decisions. It does not change model inputs, production routes, or
the existing manual controls. The output contains private frame fingerprints
and timing data. Keep all media and output out of version control and CI.

The supplementary scout scans vertical translation at 10 Hz by phase
correlation in the upper three quarters of a scaled image. It requires
sustained down and up runs and a competing near-stationary peak to suppress
simple camera pans. The timing is approximate. It can follow other moving
objects, people, or camera motion. It cannot classify lifts, camera angle,
or depth. Landscape and nonzero source timelines keep baseline results only.

New centers within 1.1 seconds of any prior window, even an abstention, are
dropped. Close new centers are both dropped. Excess windows disable additions.
For the remaining centers the original dense selector can abstain. Display
only rows with a cue, ordered by timestamp. Candidate indices are identifiers,
not chronological repetition numbers. Resuming starts on the next source frame.

For each zoom, check the original screen and the separate rail status. A
possible-fixed-strip warning requires a partial neutral strip with two edges
at the cue and similar geometry in at least three of four context frames,
including both sides of the turn. It may reflect background or equipment.
The test can miss moving, short, steep or non-neutral occluders. No warning
establishes visibility. Never draw anatomical points or pass/fail lines from
these signals. Never convert the number of cues into an accuracy claim.

Only synthetic fixtures are used by the automated tests.

    python3 -m unittest discover -s tests -p 'test_surface*.py'
