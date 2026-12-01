# Staff client file indicators and direct destinations — 2026-12-01

## Scope
- The file overview includes actionable active-program, weekly/total workouts, last workout, pending reports/videos and notes indicators. Program and workout links focus the exact authorized program or session; report and video links open pending-only filters with an option to view all. Weekly workout links apply the existing training timeline date filter.
- Readiness opens readiness, pain opens the recorded body region and corresponding rehabilitation section, return plan opens return-to-activity, and nutrition links open authorized measurement/weekly sections or shared summary only. Clinical shortcuts open the exact existing medical passport subsection (background, documents, recommendations).
- Team roster count pills and individual activity indicators become direct links; the document review queue links to the document subsection. Staff shortcuts preserve the same client and validate allowed tab/subsection values. No new API, schema, permission, or clinical decision changes.
- Compact mobile tab navigation and a persistent return to file overview action. Existing program draft guard retained.

## Verification
- TypeScript passed. Complete local regression suite: 2,380 tests passed, zero failures. Focused localization/navigation checks also passed.
- Actual component browser tests use synthetic records only, checking Hebrew/English, light/dark, 320/390/1440 widths, exact destination/record focus, pending filters, medical permission, shared nutrition, same-document route changes and roster refresh after feedback.
- LAB only; production and actual patient records were not changed.
