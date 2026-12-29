# DoctorCoach 6.0 | Calendar verification

## 28 December 2026 | Rescheduling an event edited by its owner

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/310b6b1bc894ffdf5b80aabea741a7477005c808) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Earlier checks](doctorcoach-6-readiness.md) · [Launch checklist](2026-12-06-final-launch-readiness.md)

Isolated LAB v190 (b21c4716, including #140) served 100%. Main was unchanged at 748e9ff6. All seven workflows passed on the previous candidate e6894ed8.

### Reproduction and change

1. Schedule a synthetic consultation, sync once, then set a room, color and additional private property on the simulated provider event.
2. Move the appointment. Lose the response after the provider accepts the change. On e6894ed8 the room was already gone before retry. The limited lookup and full [event replacement](https://developers.google.com/workspace/calendar/api/v3/reference/events/update) omitted owner fields.
3. Existing events now use a conditional [partial update](https://developers.google.com/workspace/calendar/api/v3/reference/events/patch). DoctorCoach still controls the generic summary, description, times, private visibility, busy status, confirmation and reminders. An update requests only the ID in its response. The separate readback must confirm ownership, no guests, timing and privacy before the local receipt advances.
4. Retry after a lost response. Verify one event, the revised times, original room, color, extra private property and an up-to-date ETag on each attempt. A separate test revokes authorization during a rejected update. Token refresh must not cause another mutation.

### Limits and release checks

- 69 focused local checks passed with in-memory SQLite, a minimal appointment fixture and a simulated provider. The draft records the integrated CI results. There was no live Google access, invitation, deployment or change to a real appointment.
- The partial update costs three Google quota units per request. This avoids reading and resending a full event. Explicit reminder arrays still require merging. If Google continues to report an unspecified end, keep the booking unverified until the provider reports a fixed end.
- Before pilot expansion, verify on an approved matching LAB build with a dedicated test calendar and a synthetic appointment without guests. Check the same event ID after moving and retrying, preserved owner fields and reminders, private visibility, exact Israel times and cancellation. Physical iPhone and Android, microphone and provider sign-in remain unverified here.

### Integration follow-up

Both new regressions and all 4,507 standalone tests passed on [4a0a5112](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4a0a5112f9726a04739245a28531e1fe984eba91). The [consultation browser](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52366493424/job/161971383708) and [Worker fixture](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52366493412/job/161971382598) still simulated full replacements and ignored partial updates. Both test providers now apply updates to the existing event by URL and reject a stale ETag. The browser test checks the owner's room after a reschedule as well as privacy repair and event count. Two local provider simulations passed before the integrated rerun.

The [built Worker](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52367526855/job/161974941958) and [consultation browser](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52367526798/job/161974941504) passed on ecff69c0. The mobile pilot uses a [separate synthetic provider](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52367526855/job/161977867959) that still ignored PATCH. Its fixture now checks the same ETag and updates the same URL-addressed event. A local simulation verified the change, leaving the pilot assertions intact.

## 29 December 2026 | Reconnecting after a failed verification

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/86fb95b5d782aabef8202a63ee9875a868905f40) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

A previously verified appointment can fail its next explicit verification without changing the booking version. On 9120a7c7, reconnecting the Google account cleared that error when refreshing the queue. The earlier receipt made the appointment appear synced and removed it from retries without checking the event. A hosted JavaScript simulation using the reconnect comparison and the status and pending expressions reproduced that transition. The new comparison preserves the error for an unchanged version. Only a newer booking can supersede an existing queue entry during reconnect.

Two regression cases use the local database and simulated provider, with and without disconnecting first. Move a synthetic event on the provider, fail the verification, then reconnect. The affected booking must remain in the queue, while a second verified appointment stays synced. An ordinary retry must repair the original slot with one PATCH, confirm it by readback and leave exactly two events for the two appointments. See the draft for commit-specific CI results.

Preflight found isolated LAB v190 at 100% (b21c4716 including #140) and main 748e9ff6. No merge or deployment. This simulation does not establish whether any live appointment was affected. No real accounts or events were accessed. Real OAuth, secondary Google test calendar and physical mobile acceptance require dedicated accounts, devices and an approved matching build.
