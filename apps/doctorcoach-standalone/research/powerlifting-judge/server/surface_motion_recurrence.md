# Offline timing agreement across repetitions

Use only original development recordings and corresponding unmodified motion reports. The diagnostic supports 4–60 seconds of 512 × 910 upright footage at 30 fps. It accepts 3–12 distinct automatic motion cues. It checks the video hash, timeline, geometry, and the original RGB digest for every cue. Use a new, private destination.

    OPENBLAS_NUM_THREADS=1 python3 surface_motion_recurrence.py VIDEO REPLAY.json PRIVATE_RESULT.json

For each fold, remove one cue from the list, search the full timeline using just the remaining cues and record every returned interval. A second, retrospective test uses only the first two cues. Neither search uses user marks. The eligibility of the clip and the cues used as references still depend on the existing detector. Search is not restricted to a window around the withheld time.

The algorithm compares temporal changes across five samples spanning 0.8 s. It removes static content and average brightness variation, checks for a reversal at two time scales, and allows a small translation of the sequence. It excludes reference neighborhoods, ambiguous peaks, and weak or conflicting votes. It needs two supporting references. Intervals use inclusive presentation indices. Blank results are abstentions. Never replace a missed frame with the nearest hit or extrapolate a point across an abstention.

Agreement with an existing cue cannot establish whether it is a true bottom. Repeated camera movement, spotters, plates and unrelated motion can mimic a repetition. This cannot initialize landmark detection, make a depth call, or create independent labels. It does not modify the application, original decisions, or release flags.

    OPENBLAS_NUM_THREADS=1 python3 -m unittest discover -s tests -p 'test_surface_motion_recurrence.py'
