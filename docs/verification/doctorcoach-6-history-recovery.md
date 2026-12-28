# DoctorCoach 6.0 | Completed workout history

## 2026-12-28 | Correcting a recorded set

[Code and regression tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e989d6dd37a51f65c11c700961cb43ec893683f4) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Earlier checks](doctorcoach-6-readiness.md)

Cloudflare reported isolated LAB v190 at 100% (b21c4716, including #140). Main was unchanged at 748e9ff6. All seven workflows passed on [94a725c2](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52293372247). This candidate continues that draft. See the draft for results on the new revision.

### Reproduction and outcome

- Use two occurrences of the same exercise, each with two sets, a target of 8, actual effort of 7, pain of 2 and a manually selected second load. Change the first weight from 20 to 22.6 kg. Inject a response matching the edited weight while dropping a report or changing a different set. The previous controller accepted the correction and replaced the displayed workout. A rejected request carrying a session could also change the feed. This was simulated. No live data loss observed.
- Now check the exercise rows, totals, timing and summary. For a direct correction, compare the workout against the exact permitted changes, including manual weight attribution. Keep the editor open for review on a mismatch. A replay may include another completed correction. Ignore attached workouts on rejected writes. Both next-day reports and set corrections reject replies older than the last observed revision.
- Thirteen correction cases failed on the parent. A stale check-in also reproduced a rollback. All 43 controller tests passed locally after the fix using synthetic responses, including an RPE-only change to 6.5 that kept both weight sources and the second occurrence intact.

### Pilot decision

Hold expansion under the [launch checklist](2026-12-06-final-launch-readiness.md) and [10–20 trainee pilot plan](doctorcoach-6-pilot-he.md). No merge or deployment. Signed-in acceptance needs a matching approved LAB build. Physical iPhone and Android, microphone and dedicated external sign-in and Google Calendar test accounts were unavailable. Browser emulation and synthetic provider tests are recorded separately in the draft.
