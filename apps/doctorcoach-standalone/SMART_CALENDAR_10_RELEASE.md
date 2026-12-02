# Smart Calendar 10.0 — draft candidate

The calendar is an additive planning layer in My Plan and the coach's Smart Program cycles.
- Day/week/month navigation, one planned workout slot or rest entry per day.
- Actual sessions are read from training history; retrospective free sessions never satisfy a scheduled program slot. Calendar status distinguishes recorded, planned, unrecorded and rest. Dates use Asia/Jerusalem.
- Move/edit/delete future or today's unfinished entries; no session or prescription is mutated. Duplicate dates and stale versions conflict. Past entries are retained.
- Owner-only scheduled appointments and opt-in same-day in-app training reminder (existing notification consent/preferences/quiet hours apply). No external mail, push or calendar integration is added.
- Coach read-only view limited to authorized, authored/applied program history, including their linked cycle phases. No private self-training, appointment details or cardio-only entries without sharing. Unpublished coach cycles are not exposed to trainees.
- Calendar currently supports individual dates; recurring training rules, explicit appointment scheduling, and automatic block publication are not part of this change.
- Migration 0072 is additive, with account-deletion barriers and purge coverage. Apply it before deploying the code; no production deployment is performed by this change.
