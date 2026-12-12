# Checking development feedback against original video

Use this offline for the 3.34 and 3.35 visual galleries and 3.36 timing gallery.
Keep private inputs and output outside the checkout. Use only development
recordings. Reserve separate sessions for independent review, including any
re-encodes of the same recording.

```sh
python3 surface_feedback_intake.py \
  --batch "$PIN_A" "$ORIGINAL_A" "$RETURNED_A" \
  --batch "$PIN_B" "$ORIGINAL_B" - \
  --video "$DEVELOPMENT_VIDEO"
```

Obtain each SHA-256 pin from the original private evidence log before reading
responses. Supply one original proposal file per batch, the corresponding
explicit response export or a dash to check frames alone, and one video argument
per source. Use a separate batch for each cumulative export. Preserve each
original export separately. Never ingest browser storage. Save successful
output privately under a fresh name.

The verifier re-decodes the requested indices and checks the source digest,
presentation timestamps, unrotated dimensions and decoded RGB digests. It
counts unique frames by video digest and presentation index across galleries.
Aliases and PNG encodings can differ. Identical poses at different times remain
distinct. Re-encoded videos require session-level grouping outside this tool.

The output links events to immutable proposal and export digests and the
zero-based history position. Matching cumulative prefixes are counted once.
Divergent histories fail closed. Event counts include revisions and rejections.
They cannot be used as counts of approvals, unique examples or votes.
Retain a timing choice separately from appearance edits. A time change never
copies marks. A timing rejection carries no chosen frame. The 3.34 gallery
allowed separate edits on neighbors. In 3.35 only timing can change there.

This is a consistency check. A file alone cannot establish who replied, that
they saw the image or that a contour denotes an anatomical boundary. Verify
provenance independently before using any development feedback. The tool does
not persist responses, train a model, issue a depth decision or unlock release.
