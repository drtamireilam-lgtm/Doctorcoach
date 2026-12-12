# Source-copy screening before held-out validation (3.15)

File hashes distinguish bytes, not recordings. Re-encoding or container
metadata changes can produce new hashes for the same footage. Before assigning
training and holdout splits, run the private source-copy screen against the
original recordings. The manifest has this shape (synthetic identifiers shown):

```json
{"schema":"dc-private-source-audit-v1","sources":[
  {"video":"source-a.mp4","sourceSha256":"<actual SHA-256>","sessionId":"unverified-group","split":"unassigned"},
  {"video":"source-b.mp4","sourceSha256":"<actual SHA-256>","sessionId":"unverified-group","split":"unassigned"}
]}
```

```sh
python server/surface_source_audit.py PRIVATE_SPEC.json PRIVATE_MEDIA PRIVATE_REPORT.json
```

Review every suspected repeated recording, keep copies within the same session
and split, and remove duplicate footage from the evaluation cohort. Re-run on
the proposed training and holdout cohort; resolve all session/split conflicts.
The report is private and does not alter the review manifests or assign splits.
It refuses incorrect source digests and emits no claim of anatomical recognition
or verified independence. The pilot release gate must still require independent
recording/session provenance, even when the screen passes. This is a conservative
aligned full-length copy screen, not a general deduplication method: trims,
different time offsets, crops, mirrors and larger transformations can be missed.

Real local upload check: three uploaded files were screened alongside the two
previous recordings that appeared similar. Two aligned-copy pairs had distinct
file hashes but almost identical sampled RGB pixels. These were not counted as
new recording sessions. The remaining upload produced zero automatic timing
windows with the existing paired and side scouts; coverage is still unverified.
No new independent anatomical or timing labels and no deployment. Only generic
code, synthetic tests and aggregate documentation belong in Git/CI.

### Keeping development exposures out of holdout (3.40)

Keep the private list of development source SHA-256 digests with the cohort.
When assembling or subsetting a review manifest, include the **union** of the
development inventories and all suspected copies of those recordings in the
top-level JSON array `developmentSourceSha256s`. Copy the list even when the
corresponding development frames have been removed. The development intake
builder includes all its input digests automatically. Original manifests
without a registry still need the private list added when assembling a new
cohort. Never publish that list.

Both training readiness and offline evaluation check the list, development
flags and prior estimates before filtering unassigned frames. A known
development source or a named session shared with one is excluded from
holdout, including other frames without a development flag. When both images are available,
the checks also reject holdout pixels identical to a pending development
frame. Other frames from unlisted re-encodes can still slip through.
These checks cannot infer missing session provenance or establish independence. Continue screening source copies and checking the
private inventory against the manifest before each evaluation.
