# Role-aware medical home — 2026-12-01

## Scope
- A fresh root entry uses the server-verified clinician role to open the existing medical workspace. Explicit deep links and personal home remain available; delayed/failed account checks do not override a chosen route.
- Installed-app launches use the role-aware launch fragment. Non-clinicians retain the previous training-plan launch behavior and normal web home. No role, authentication, API access or schema changes.
- Clinical overview uses existing authorized appointment, message, medical-review, document-review and shared weekly-report data. Israel time determines today's scheduled appointments. Errors are shown as unavailable (not zero); capped and partial counts are marked.
- Medical metrics navigate to existing messages/appointments, focus the corresponding document and medical-request queues, or filter the roster to pending reports. Patient file and personal home are explicit actions. Clinical mobile navigation and the logo return to the medical workspace.
- Synthetic verification only: no patient records accessed or changed. LAB only; production unchanged.

## Verification
- TypeScript: passed.
- Complete local regression suite: 2,379 tests, 0 failures.
- New actual application-shell browser suite covers Hebrew/English, light/dark and 320/390/1440 px, role isolation, explicit/deferred navigation, installed app routing, counters, and unavailable API handling.
- Fixed a pre-existing month-boundary assumption in the progress browser fixture (choose a period containing the generated history), and use an available local test server port to avoid unrelated port collisions.
