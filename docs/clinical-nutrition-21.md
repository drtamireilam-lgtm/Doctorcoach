# DoctorCoach Clinical Nutrition 21.0 — joint care plan (candidate)

The active clinical team remains Dr. Tamir Eilam and Lior Zelikson (ליאור זליקסון) only. No Nadav participation, automatic staff assignment or real identity changes.

## Implemented
- A bilingual joint care plan in the patient's personal nutrition workspace and the two professionals' scoped patient nutrition workspace.
- Physician or dietitian authors individual goals and follow-up tasks, chooses responsibility (patient, Tamir, or Lior), documents the exact title/detail and optional due date. These are professionally authored records, not automated treatment, dietary, weight, or exercise prescriptions.
- Each item separately awaits the patient's explicit approval of the exact content and future structured progress status. The other professional cannot see an unapproved item. Patient may decline or withdraw the sharing at any time; withdrawn items are not visible to either staff member.
- Only the designated assignee updates the structured progress state (not started, in progress, review requested, completed). Counts show completed shared goals/tasks and review requests; each item shows the last progress update and optional due date. Completion indicates the assignee's report, not an independent clinical assessment or treatment outcome.
- Original author can remove an erroneous or superseded item; patient retains the history. Replacements require a fresh item and consent. Text and due date cannot change silently after approval.
- Both staff require exact configuration, currently valid medical/nutrition relationships, latest necessary consent and verified dietitian qualification. Pair mismatch or revoked access fails closed. Private no-store API; version checks guard stale approval and progress writes; account deletion blocks writes/read access and includes patient-owned plan data in export and purge.
- Migration 0075 is additive, with patient/client and author deletion barriers. No private journal, medical file, lab result, or clinical note is automatically copied. No messages, reminders, booking or account invitation are sent.

## Release and activation prerequisites
- Depends on Clinical Nutrition 19 and 20 source. Verified candidate tree and CI are prerequisites to any controlled LAB upgrade. Migrations 0074 and 0075 require target-schema inspection, backup, ordered application and explicit release approval. Synthetic identities only in LAB.
- Lior's actual email remains deferred. Verify identity and qualifications through the existing workflow, configure the exact email, and assign the dietitian-only role. Obtain the patient's actual role-specific grants/consent before sharing.
- No real staff activation, credentials, production deployment, permissions or deletion has occurred through this development work.
