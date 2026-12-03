# DoctorCoach Clinical Nutrition 22.0 — joint clinical board (candidate)

The active joint team remains Dr. Tamir Eilam and clinical dietitian Lior Zelikson (ליאור זליקסון). No third professional or real account activation.

## Implemented
- A bilingual, read-only clinical board in both professionals' existing dashboards. It aggregates only patients jointly assigned through active medical and nutrition-specific relationships with current required consent and verified dietitian qualification. Each professional's separate existing dashboard remains available.
- Per-patient counts of shared open/incoming referrals, unfinished shared goals/tasks, items assigned to the current viewer, review requests, manually assigned due dates within seven days or past due, and the first open due date. Pending consent is counted only for the current original author. Declined, revoked, completed or cancelled items are excluded from appropriate open counts.
- Search by name and filters for my work, open referrals, unfinished goals/tasks, review requests, due dates and own items awaiting patient consent. Search/filter is server-side before the 100-record display cap; totals describe displayed rows only. Sorting by due date/name is administrative, not clinical urgency.
- Direct links open the existing scoped nutrition file at the referrals or joint plan section. No automatic clinical triage, recommendation, risk scoring or change to treatment.
- Authorization and aggregate calculation use one SQL read snapshot. Only exact configured pair; fail closed on credential, assignment, role, consent or deletion lock. No titles, notes, medical file content, meal/weight records, medication lists, contact details, appointment details or other provider data are copied into the board. Dates refer to agreed plan items, not calendar appointments. Private no-store API.
- No new database migration. Existing additive 0074/0075 must be installed before this code can operate. Existing dietitian-specific worklist remains separate.

## Release gate
This source candidate changes no production or LAB configuration. Prior clinical nutrition migrations must be backed up and applied in order only after target-schema review and explicit release approval. Lior's exact email and verified identity/qualification remain deferred. No real client data or access is introduced by the synthetic tests.
