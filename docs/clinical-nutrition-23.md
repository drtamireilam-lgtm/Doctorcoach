# DoctorCoach Clinical Nutrition 23.0 — in-app clinical notifications (candidate)

Team: Dr. Tamir Eilam and clinical dietitian Lior Zelikson (ליאור זליקסון) only.

- The existing bilingual notification bell now includes live, count-only joint-care actions: patient referral/plan sharing approvals, received shared referrals, assigned unfinished goals/tasks, requests for the other professional's review, and manually set due dates within seven days or already past due.
- Clicking opens the personal nutrition view or the professionals' scoped clinical dashboard and brings the relevant section into view. No separate inbox or duplicate badge is created.
- Counts are based on current data and clear when resolved/withdrawn; they are not dismissible while an action remains open. Existing notification consent, Team category preference and quiet hours govern display.
- Exact configured pair, both active care assignments, current terms/privacy/health/team consent, credential verification, and account deletion are checked together in the aggregation query. Pending items are visible as counts only to their patient; staff receive only consented shared actions in their authorization scope. Other roles cannot receive foreign-patient counts. No patient identifiers, names, notes, measurements, titles or clinical details in the new notification payload.
- In-app feed only. These kinds are intentionally not added to the background device push dispatcher, email, SMS, off-app reminders or emergency alerts. No automated diagnosis, triage, or treatment advice. No new database migration.
- Uses existing migrations 0074/0075. No live account, configuration, service or deployment changes; professional account and qualification verification are separate. All tests use synthetic identities.
