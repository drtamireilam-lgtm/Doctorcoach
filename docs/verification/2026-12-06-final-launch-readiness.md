# DoctorCoach Final — Launch Ready candidate
Date: 2026-12-06. Scope: existing integrated Stability and Intelligence branches; no Production deployment.

## Release scope
- Intelligence 2.0 extends the existing Progress overview with seven-day dates, review actions, exact authorized rehab-record links, recorded workout history navigation, existing performance analysis and readiness check-in. No automatic medical clearance, diagnosis, program changes or extra data sharing.
- Keep approved public professional profiles separate from portrait publication; medical consultation still filters the physician's services, nutrition follows its own existing pathway. Retired service/profile must not reappear.
- Retain the current training, RPE, offline sync, calendar, anatomy, clinical and Powerlifting Judge functions. No schema migration introduced here.

## Acceptance gates (all mandatory before release)
- Candidate commit-specific CI, Smart Quality, navigation light/dark, isolated anatomy and Smart Training; no skipped required checks. Record exact commit and links to each result.
- Browser scenarios in HE RTL and EN LTR at 320/390/430/768/1440 where supported; Chromium and WebKit. Exercise and pain-report navigation must select correct record/context, no horizontal overflow or unexpected console error.
- Existing API checks: account isolation, current permission checks, revoked access, local pending versus server-confirmed workout, no duplicate sync, no private data on public endpoints. Synthetic records only.
- Home build budget <= 2,150,000 raw bytes and <= 550,000 gzip bytes; compare actual-device load, response, and anatomy memory to previous verified LAB, without representing static budget as actual latency.
- Existing LAB preview must be preserved until candidate checks pass. Before LAB promotion record deployed version, migration/rollback readiness and target verification. Verify candidate deployed SHA and perform signed-in acceptance with dedicated synthetic test accounts.
- Physical iPhone and Android: sign-in, home, workout logging, voice consent/manual fallback, offline retry, history, anatomy layer switching and back navigation, medical dashboard; document exact device/browser and result.
- Record unresolved findings, use explicit go/no-go. No Production deploy or merge to a production-triggering branch without owner approval.

## Status
Candidate prepared; final approval is pending CI, LAB deployment verification and physical device acceptance. Local tests are evidence only, not live acceptance.
