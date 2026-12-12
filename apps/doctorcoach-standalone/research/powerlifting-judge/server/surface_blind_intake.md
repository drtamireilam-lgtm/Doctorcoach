# Private development intake (3.32)

Use only on the local review workstation. Keep the output, media, reports and
any exported annotations out of source control and CI. Never publish the
review page. No end-user marking is part of the automatic flow.

Screen original recordings for copies before import. Keep one file per
recording. Check recording sessions separately. Distinct files, pixels or
reviewer aliases do not establish independence.

    python3 surface_motion_cycles.py ORIGINAL PRIVATE_TIMING.json
    python3 surface_blind_intake.py FRESH_DIRECTORY --input ORIGINAL PRIVATE_TIMING.json
    python3 surface_review_ui.py FRESH_DIRECTORY

Repeat the --input option in the same command for additional recordings.
The intake checks the full video digest, presentation times, and selected
RGB hashes, then saves unmarked full frames at the cue and at both ends of
the existing 100 ms neighborhood. It never imports model coordinates,
warnings, depth calls or training labels. Each source frame is bound to its
index and exact PNG. Randomization hides which of the three images was
selected from the review page. This is blinding to predictions, not to the
video content, time or source identity.

The manifest starts with no reviews, session unassigned, and split unassigned.
For training only, merge private independent exports with surface_merge_reviews.py.
Use verified session provenance before setting a training split. Do not use
these development clips as held-out tests. Freeze a separate set of unseen
recordings before running the standard independent timing and anatomical
evaluation. Review all repetitions there, including missed and obscured ones.
The selected development frames are biased toward detected motion.

Training readiness and vision evaluation check all assigned rows before
counting labels. One source cannot represent multiple sessions. Repeated
source frames, identical decoded RGB frames even in different encodings,
and overlap of session groups are rejected. The exact RGB check does not
detect all lossy re-encodes or trims. A reviewer cannot be counted twice via
case, compatibility characters or surrounding whitespace. Human independence
still requires separate verification. These checks do not authorize release.
