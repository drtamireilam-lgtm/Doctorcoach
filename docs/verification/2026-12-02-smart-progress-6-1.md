# Smart Progress 6.1 — comparison charts

Base: Smart Progress 6.0 (3e8562a3c0b88945498a2e57afa362159997618e).
Scope: existing personal progress screens; no new database or permissions changes.

- Single exercise chart remains available. Comparison mode allows up to six distinct tracked exercise series, with independent toggles and unique color/dash slots. Dates share a real calendar axis; daily external load and e1RM are maxima, actual RPE is weighted by reported sets, and relative load change uses the first valid load of each series within the selected period. Absent values remain absent. Tap/focus a point to show date, metric and recorded workout details; accessible value tables retained.
- Existing body measurement plot now includes raw saved daily weights, individually toggled trailing 3- and 7-calendar-day averages (minimum two measurements, no fabricated days, no extrapolation), point selection with recorded value, average and coverage count. Historical date comparison and circumference charts retained. Descriptive historical readings only; no weight-loss goal, forecast or recommended pace.
- Both languages and responsive CSS; existing owner-scoped data paths unchanged.

Verification:
- TypeScript pass.
- Focused regression suite: 45/45 pass, including 8 new domain/UI tests.
- Full suite: 2499/2509 pass, same 10 known baseline failures (nine import upload fixture mocks and one migration assertion).
- Isolated standalone build, static isolated config check and built Worker HTTP smoke pass using synthetic data.
- Synthetic bilingual multi-width browser acceptance extended (three lifts, metric changes, toggles, point selection, daily data and averages, overflow). Local browser launch blocked by missing /usr/lib/chromium/chromium (exit 127); CI browser acceptance remains pending. Not a visual QA pass.
- No production deployment.
