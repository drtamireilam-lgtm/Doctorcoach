# Structured medical consultation summary — 2026-12-01

## Scope
- Existing appointment card and medical timeline visit detail share one editor/view. Six fields: reason, recorded findings/assessment, recommendations, training restrictions/adaptations, tests, next follow-up date. No generated medical advice, duplicated notes, automatic completion, or follow-up task.
- Clinician may save a private draft for a scheduled/completed/follow-up visit. Publishing requires an explicit confirmation and a completed/follow-up appointment; a later draft does not alter the last shared snapshot. No patient-accessible editor or draft existence/latest version. Exact client/appointment and current clinician/consent checked for reads and writes.
- Append-only versioned snapshots (0067 migration) with guarded CAS, idempotent request identity, atomic audit, account-deletion barrier, dependent purge and shared-only patient export. Old consultations are unchanged. Latest shared snapshot appears as a dated clickable event in the existing timeline; drafts never appear there.
- Patient and clinician can print/save the shared snapshot as PDF using the existing escaped RTL/LTR print view. Saved clinical line breaks, recorded patient name, visit date, clinician, version and next follow-up preserved. Drafts are not exported by this action.

## Verification
- TypeScript passed; 2,393/2,393 complete local code tests passed, including additive migration and account deletion. Final atomic read-snapshot change also passed six focused summary tests.
- Browser cases use synthetic appointments, not actual patient records: six HE/EN viewport cases per light/dark theme verify private draft, explicit publish after appointment completion, patient read-only view, actual print document contents, timeline entry, later private revision, and denied read.
- Deploy only to isolated LAB; production and original patient/appointment values unchanged.
