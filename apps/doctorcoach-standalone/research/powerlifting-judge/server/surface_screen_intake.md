# Offline frame screening intake

From this directory, run locally with a trusted, original development kit and its original gallery stop map. Supply the unmodified private v1 export as the last argument.

```
python3 surface_screen_intake.py PRIVATE_KIT ORIGINAL_ROWS.json RETURNED_SCREEN.json
```

The first two inputs must come from the kit operator. The returned document cannot establish a trustworthy order or prove who reviewed the frames. Use the original JSON directly because a gallery import and re-export can regenerate metadata and mask discrepancies.

The 3.33 map has up to 28 ordered stops. Each has a two-digit id and three frames (−100, 0, +100 ms rounded). The time anchor is a motion cue. Compare the map against the original replay windows and source pixels when preparing the gallery. This command checks the resulting map against local kit metadata and PNG digests, then checks every returned frame against that map. It does not decode video or verify an altered gallery.

Only a count summary is emitted. A timing objection refers to a sample, visibility does not imply a coordinate, and optional coordinates are counted separately. Neither this summary nor any suggestion-assisted responses are inputs to the blind review merger. Keep all files local. Use synthetic fixtures for CI.
