# Same-recording overlay experiment

This offline diagnostic takes two distinct user-reviewed repetitions and a third repetition from the same recording. Test whether the two visible marks are repeatable on a new frame. The marks are an external fold and a clothing contour. Neither is anatomical ground truth. Never use them for judging, fitting a depth model, or evaluating independent accuracy.

The caller must check source digests, decoded frame identity, development split, and explicit responses against original proposals. Supply the recording hash as source, the repetition ID as repetition, the presentation index as index, and the decoded RGB PIL image as image. For each guide, supply a dict with red and green integer pixel pairs. Pass two (Sample, points) pairs to compare alongside the target Sample. Count refusals as missing coverage, with no fallback to rigid translation. Never select a neighboring success as a substitute for the requested frame.

A normalized full-frame search uses a shared crop to initialize the positions. A fixed translation would preserve the gap by construction. Search each mark separately in a limited neighborhood and require both guides to agree. Texture tests can reject some flat occlusions but cannot establish visibility. Fixed pixel thresholds are exploratory and resolution sensitive. The check cannot establish identity of the lifter, find the bottom, or initialize on an unseen recording.

Run synthetic checks from the server directory with

    python3 -m unittest discover -s tests -p 'test_surface_overlay_repeat.py'

There is no application or inference endpoint integration. Keep media, feedback, and coordinates private.
