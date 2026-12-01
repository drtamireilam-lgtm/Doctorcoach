# Medical document review — 2026-12-01

## Scope
- Ready medical documents have implicit pending status until a clinician explicitly starts or confirms a review. Viewing/downloading is not a review. Message attachments are excluded.
- The clinician dashboard includes a medical review queue (pending and in-review); patients can see status and the explicitly shared comment in their medical file, without review editing permissions.
- Existing medical grants, clinician identity, consent and document ownership remain required. Updates use optimistic concurrency and atomic audit insertion; archived documents are excluded. Review history is included in owner export and account purge.
- Migration 0066 adds an empty review-event table and unique document/version index without changing existing document rows or granting access.

## Local verification
- TypeScript: passed.
- Complete test suite: 2,376 passed, 0 failed.
- Browser smoke: 12 combinations (Hebrew/English, light/dark, 320/390/1440 px). Verified explicit review and sharing, queue removal, patient read-only status/comment, denied access and no horizontal overflow.
- Synthetic fixtures only; no actual patient records were viewed or changed during verification.

## Release boundary
LAB only. Production is outside the scope of this change.
