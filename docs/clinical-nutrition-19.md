# DoctorCoach Clinical Nutrition 19.0 — Lior Zelikson (ליאור זליקסון)

## Stage 1 (candidate)
The owner has designated Lior as the project clinical dietitian. The bilingual public profile and homepage support shortcut link to the existing nutrition workspace; the clinical pathway provides documented assessment, plan and weekly check-in status, and counts loaded weekly reports without a current reply. The new optional fields are self-reported diagnosed conditions, medications, supplements and access needs; weekly options cover appetite, food tolerance and food access. No automated diagnosis, feeding prescription, calorie calculation, weight-loss projection or automated nutrient target is introduced.

Existing versioned wellness JSON persists the changes; older form updates preserve newly introduced optional fields for the same record/version. No schema migration is needed. Existing role, health consent, nutrition-specific sharing, credential verification and atomic write gates remain authoritative. Only the existing authorized nutrition bundle is used for the pathway. The public profile is independent of authentication, staff grants, clinical credential attestation, portrait permission, service publication, fees, appointment authority and payment. No historical Lior portrait or social link is republished, no historical prices/offers are made public, and Nadav's current visibility is unchanged.

## Activation gate (separate)
Obtain Lior's exact chosen sign-in email and confirm identity and qualification via the existing owner attestation workflow; create/verify the account before assigning a dietitian-only role. Do not guess an email, self-verify credentials, share a real client file or publish a photo/service/price without appropriate consent. Existing LAB management activation is a separate approved change. No production or real account changes in this candidate.

## Follow-up product roadmap
1. Dietitian-focused patient queue, unanswered report follow-up and referrals with explicit consent and no automatic clinical risk grading.
2. Patient-owned food diary and symptom/tolerance notes with optional context; no automatic calorie limits or weight-loss targets.
3. Clinician-reviewed laboratory and medication context, secure documents, care-team handoff and plan version history without duplicate patient data.
4. Individualized clinical follow-up pathways (e.g. diabetes, gastrointestinal conditions, sports nutrition) only after the provider defines expertise, eligibility and review process. No automatic clinical recommendations.
5. Dietitian-approved educational content and accessible bilingual guidance, user-defined non-weight goals, appointment requests and agreed service configuration. No payment or price changes by default.

## Stage 2 (candidate) — ready for Lior's account onboarding later
- Dedicated dietitian worklist, with search, assessment and plan documentation, last weekly report, pending replies, and direct links to the nutrition tab in the existing assigned patient's file. The worklist is a read-only documentation queue, not an automatic clinical urgency score.
- Eligibility is evaluated in one read snapshot: active dietitian staff role, verified qualification, active nutrition-specific care relationship and latest required terms/privacy/health/team consent. No private meal, medication, medical or measurement content appears in the queue. Unverified dietitians see no patients in the new worklist. Existing generic dashboard API permissions are not changed; the dietitian's UI uses the dedicated queue instead of the generic trainee roster. Existing communication and team tasks remain available through their existing role-scoped permissions.
- Daily food/tolerance journal: patient-reported meals, tolerance or symptoms and drinking observations. Allows a journal-only record without weight, tracking scores, calorie targets or any automatic treatment/feeding recommendation. Other professional roles do not receive the journal through summary sharing. Older form updates preserve the added values. No new database table or schema mutation.
- Patient-owned assessment also accepts test results that the patient chooses to share (human-entered with date and units if known) and care questions. The verified dietitian can document topics to revisit at follow-up. This is not lab import, interpretation, medical-record disclosure or an automatic clinical decision; existing nutrition-specific permissions govern the records.
- End-to-end browser test uses an isolated synthetic identity and synthetic qualification evidence, never Lior's actual account. Covers public profile navigation, actual signed-in synthetic assessment, weekly and food diary views, the verified dietitian worklist and direct scoped client navigation in both languages.

## Activation checklist — defer until Lior supplies his email
- Confirm the chosen exact sign-in email, identity and clinical qualification evidence with the owner.
- Register and verify the individual account, assign only the dietitian role through the approved administration workflow, and manually attest the clinical credential.
- Leave medical, global admin and unrelated coaching grants off. Attach patients only after their explicit nutrition-sharing consent.
- Before any live booking, separately approve provider account mapping, service catalog publication, names, prices, cancellation terms, appointment coordination and any calendar integration. Do not republish historic offers or photos automatically.
- Perform LAB synthetic signed-in acceptance, then controlled device acceptance and release approval; do not enter actual patient data into LAB.
