# Automatic source-to-vision research intake (3.23)

The default product objective remains upload-only anatomical assessment. The
optional paused-frame marks and zoom are retained as a separate user-driven
review tool; they are not anatomical training labels.

The new local research command accepts a video directly, without a supplied
checkpoint, selected frame, annotated image, or prepared scan plan:

```sh
python3 server/surface_auto_review.py LOCAL_VIDEO PRIVATE_OUTPUT.json
```

All existing bar timing scouts consume the same decoded frames in one pass.
The existing conservative selection rule selects timing windows (paired
priority, otherwise only one coherent side scout). The source bytes and every
decoded full-resolution presentation frame are hash-bound. Nine exact samples
per window are prepared, when all nine meet the prior time/dimension limits.
Frames are decoded per window; only identities, timing and optional candidate
outputs are serialized, not images. A missing candidate does not trigger manual
selection or fabricated anatomy.

For an explicitly operator-approved and hash-verified local vision package:

```sh
unshare -Urn python3 server/surface_auto_review.py LOCAL_VIDEO PRIVATE_OUTPUT.json \
    --local-package-manifest LOCAL_MANIFEST.json --local-package-root LOCAL_MODEL_DIR
```

No API calls, provider credentials or external media transfers are used. The
local CLI adapter requires OS isolation. Candidate output must match the
model identity, exact input source, image/crop digests, dimensions, timestamp
and ROI. A failed/uncertain model or inconsistent temporal sequence yields no
selected anatomical frame. Every result remains research-only:
`anatomicalDepthVerified=false`, `officialJudgment=null`, `releaseEligible=false`.
Do not connect these candidates to the default user depth overlay before
independent held-out anatomical and full-clip acceptance tests.

## Candidate data feasibility

Public resources inspected on 2026-12-11:
- [squath_depth](https://universe.roboflow.com/emres-workspace-kk1qc/squath_depth):
  published metadata lists the specific hip crease and knee top classes
  but the export is not available without sign-in/terms, with only 43
  training images and no published model. No new data acquired.
- [CFRep](https://github.com/lc-leonardo/CFRep): independent functional-fitness
  repetition labels, not point coordinates; an invalid air squat may reflect
  incomplete extension rather than depth. Useful for separate rep-level
  evaluation only, subject to license/access review.
- [Motion capture squat project](https://github.com/jucamohedano/squats_project_v2):
  measured laboratory marker trajectories, not confirmed synchronized
  camera-pixel labels suitable for this monocular surface task.
- [ATG.AI](https://github.com/RanGlad12/ATG.AI): binary image classifier,
  separate bar tracker; author reports no annotated video test set.
  Classification alone cannot validate locations or an overlay.

No new independent anatomical labels or acceptable recognition model were
obtained. No re-run of the previously abstaining local vision models
without a new hypothesis or input. Generic code and synthetic fixtures only
in Git/CI. Keep all user media and private outputs outside the repository.
