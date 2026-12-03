# DoctorCoach Clinical Nutrition 20.0 — coordinated care (candidate)

Active project care pair: Dr. Tamir Eilam (physician) and Lior Zelikson (clinical dietitian; ליאור זליקסון). Nadav is not in the project team or this referral workflow. Historical records are not erased and no existing account changes are performed by this candidate.

## Implemented
- Shared referral workspace in the personal nutrition view and authorized clinical staff nutrition view, in Hebrew and English.
- Either of the exact configured professionals can create a referral with a selected summary, question and organizational pathway (general, sports nutrition, medical nutrition, food tolerance, joint follow-up). These are documentation categories, not clinical protocols or automated advice.
- The patient reviews the exact immutable summary and question, explicitly accepts or declines sharing, and may revoke a shared or completed referral. The recipient cannot read unapproved, declined or revoked referrals. Only the recipient can mark a shared referral completed. No automated transfer of files, medical records, dietary logs, lab results or treatment plans.
- Both staff members require active role-specific care connections and current health/team consent; the dietitian additionally requires an active verified qualification. The exact pair is resolved from one configured owner physician and one exact Lior email, failing closed otherwise. No fallback to a general coach or another dietitian.
- New additive migration 0074 adds a table, index and account-deletion write barriers. Patient export includes the referral history; account deletion purges the patient-owned records through the existing workflow.
- No notification delivery, account invitation, automatic treatment, payment or service publication is introduced. Existing scoped notes and follow-up remain available under their existing permissions.

## Release and activation (separate authorization)
- This source candidate depends on the Clinical Nutrition 19 source. Neither this migration nor this candidate is applied to live patient data by the development work.
- Before controlled LAB release, verify the exact source tree and CI, confirm the target schema, capture a backup and apply migration 0074 in the agreed sequence. Use synthetic identities only in LAB.
- Lior's actual sign-in email is intentionally deferred. When supplied, verify identity and qualifications through the existing approved workflow, then configure the exact DOCTORCOACH_LIOR_EMAIL binding and dietitian-only permissions. Patient relationships require explicit consent. Do not infer or manufacture credentials or grant medical/admin access.
- Subsequent roadmap: clinician-authored individual goals, coordinated follow-up tasks and documented responses, clinical pathways defined by the professionals, and approved educational content. These are future work, not automatically prescribed treatment.
