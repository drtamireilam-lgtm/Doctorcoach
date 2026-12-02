# Smart Coach 11.0 — draft candidate

Extends the existing Smart Coach 8.0 dashboard; no second roster or dashboard.
- Current-program resistance-performance signals continue to use the existing conservative comparable-session rules.
- Calendar adherence compares actual recorded workouts with the last 14 fully elapsed Israel-local dates: one planned non-cardio workout slot per date, matched to a saved completed workout of the same current program/day/date. Free retrospective records, other versions, rest, today and future entries are excluded. Cardio-only slots are intentionally outside this metric.
- Calendar data is narrower than shared clinic performance: only the authenticated author of the current applied clinic program or the licensed owner of the audited active workspace assignment can access it. No reminders, appointments, personal plans or raw calendar rows are exposed. Data and permissions are rechecked before returning.
- A missing recording is not evidence of a missed session. No planned entries or unavailable permissions do not produce a completion percentage. Coverage is shown.
- Review list, planned/unrecorded filter, priority and a contextual next-action shortcut reuse existing client-file tabs (progress, program, messages, reports and videos). Independent progress, calendar and workflow signals are retained; no automatic message, prescription, diagnosis or medical clearance.
- Uses the existing paginated decision endpoint; no new table or migration beyond stacked Smart Calendar migration 0072. Build and test in isolation; do not deploy or merge automatically.
