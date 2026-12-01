# Integrated medical and progress timeline — 2026-12-01

## Scope
- Existing timeline now merges authorized medical visit records, uploaded medical documents and append-only review status events, shared medical recommendations, review requests and latest review-record updates, intake/injury updates and authorized rehabilitation revision snapshots with existing workout/wellness events.
- Date/category filters (including document, visit, medical follow-up), chronological Israel dates, compact mobile filters, clear distinction between completed and scheduled visits. Appointments use their recorded appointment date; a stored team update is not presented as a newly generated clinical summary.
- Direct links from the existing personal file and clinical client overview. Events open the exact authorized document, recommendation, injury or review entry; staff workout events can open the exact loaded session, and rehabilitation events open the relevant existing follow-up. Visit details are a read-only, exact scoped load of the existing appointment's shared team update and response.
- New read endpoint uses the existing medical consent and clinician/client guard, a single client-scoped query, final grant and ready-document recheck, audit, no-store JSON. Only metadata in event listing; no private note bodies, old shared document comments, attachments, payment data or unrelated patients. No new permissions, stored records, schema changes or clinical decisions.
- Limits are explicit (300 events, same recent document/recommendation/review bounds as passport; available tracking records). No synthetic events on the actual app.

## Verification
- TypeScript and full regression: 2,387/2,387 passed. Medical timeline tests cover clinician/patient projection, role/consent revocation, exact visit ownership, archived/restored documents, read-time grant/archival races, date/type filters and deep-link target validation.
- Actual app-shell browser tests cover six language/viewport combinations in each theme, patient and clinician navigation, date and category filtering, exact document and recommendation focus, visit details, rehabilitation destination, denied/withdrawn access. Synthetic fixtures only.
- LAB only. Production and actual patient records unchanged.
