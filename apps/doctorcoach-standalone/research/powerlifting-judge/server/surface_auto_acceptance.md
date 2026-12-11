# Automatic multi-repetition comparison (3.24, research only)

The raw-video intake from 3.23 now has a matching independent audit:

```sh
python3 server/surface_auto_acceptance.py ORIGINAL_VIDEO PRIVATE_AUTO_RESULT.json PRIVATE_MULTI_REVIEW.json PRIVATE_SESSION PRIVATE_AUDIT.json
```

The audit re-runs the existing deterministic timing scout (not the vision
model) and re-decodes all exact source frames. It compares the source SHA-256,
dimensions, timing windows, frame identities, timestamps and RGB crop hashes
against the saved result. Every reported point must be bound to those exact
pixels; hidden or uncertain points must be null. It recomputes the temporal
candidate selection rather than trusting the saved selection. A changed source,
missing window, changed frame, malformed geometry or mixed model identity
invalidates the audit. The model identity is declared provenance, not proof
that the model recognized anatomy.

Scoring consumes the existing independent, blind multi-rep review exports
(`dc-private-multi-clip-review-v1`). It first checks reviewers agree on the full
clip's count and bottom intervals; the bar reversal and selected surface frame
are scored separately. Per repetition, only matching independent anatomical
side, camera suitability and projected depth-band reviews permit a
projection comparison. Missing/uncertain/disagreeing labels or an absent
model are not successful measurements. Both positive and negative projection
agreement remain research-only and cannot permit release. The separate
held-out exact-frame landmark accuracy/occlusion audit, session independence
and real end-to-end rendering verification remain mandatory.

The tests generate a moving colored disc, not human footage. Synthetic mocked
candidate responses and reviewer records test the data contract only. No
private material or labels are in Git or CI. No real anatomical recognition
is claimed.
