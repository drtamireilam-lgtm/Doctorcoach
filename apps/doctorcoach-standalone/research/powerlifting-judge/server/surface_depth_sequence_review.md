# Private full-clip review for Judge 3.8

This is a development validation procedure, not instructions for an app user and not a competition verdict. No real labels or media belong in this repository or CI.

## Independent timing review
Two independent reviewers inspect the complete original clip at its original presentation-frame indices, without seeing model output or prior annotations. Record the narrow interval in which the actual deepest visible position occurs. Do not equate a bar reversal or a sleeve seam with a verified hip crease. If either surface, athlete, same anatomical side, or camera suitability is uncertain, leave the clip unscored. Reviewers must not reconcile labels before independent submission.

Use exact source SHA-256 and zero-based decoded frame indices from `surface_dataset.frame_times(video)` (not a player frame count estimate). The camera suitability attestation is manual; projected vertical differences do not establish 3D anatomy or an official ruling. The three research bands describe the image-plane relationship, with borderline reserved for uncertain/small separation. Do not infer hidden positions.

## Format (synthetic example; replace all fields privately)
```json
{
  "schema": "dc-private-clip-review-v1",
  "reviews": [
    {
      "sourceSha256": "<exact source SHA-256>",
      "sessionId": "<private held-out session>",
      "reviewerId": "<distinct reviewer identifier>",
      "independent": true,
      "athleteConfirmed": true,
      "sameSideConfirmed": true,
      "fullClipReviewed": true,
      "cameraSuitable": true,
      "side": "left",
      "bottomWindowFrames": [45, 46],
      "projectedDepthBand": "borderline"
    }
  ]
}
```

An incomplete or disagreeing review cannot validate a clip. Store reviews privately. Actual provider candidates are optional and require prior approved private-frame processing; never run the provider from public CI. Once available, the offline evaluator re-decodes the exact automatic sampling window and checks frame, crop, model and source provenance:
```sh
python server/surface_depth_sequence.py SOURCE.mp4 PRIVATE_SCAN_PLAN.json PRIVATE_VISION_OUTPUT.json PRIVATE_CLIP_REVIEWS.json SESSION_ID
```
The result is a research-only timing and image-plane agreement report. It must be considered alongside the frame-level held-out landmark evaluator and end-to-end rendering validation; even a perfect synthetic result is not release evidence.
