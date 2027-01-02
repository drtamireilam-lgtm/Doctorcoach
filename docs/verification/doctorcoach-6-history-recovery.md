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

## 2026-12-28 | Pound increments and corrected effort

[Code and six regression tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/7eebe23e3902dfd7ec2af18b3c03e5474dd80294) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Parent CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52302756992)

Main stayed at 748e9ff6 and isolated LAB at v190 (b21c4716, 100%). Seven workflows passed on f68054d2. Pilot constraints above still apply.

- In a synthetic 12-rep set at 95 lb, a 5 lb equipment step produced 43.09127515000001 kg instead of the original 43.09127515 kg. With actual RPE 6, 6.5 and 7 against target 8, this hid a three-set decline. Continuous mode proposed 96.1875 lb for set four. Progress also reported mixed loads.
- Keep the recorded value when the step represents the same weight. Compare saved loads within two relative machine epsilons for trends and progress. Do not change stored data, draft matching, request identity or manual choices. A real difference of 0.00000001 kg still counts.
- Five model tests failed before and passed after. The corrected third effort now holds 95 lb. RPE 10 still lowers the estimate. A sweep of 5,040 combinations included 379 unequal floating-point representations of the same load. All passed. Local Node passed 126 model and dictation checks. Database tests are delegated to CI, including reload and a manual 92.5 lb choice after another correction. See the draft for results.

## 2026-12-28 | Reporting actual effort in the first person

[Parser and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/574b5d91dda844d81608d358935097fdb45f59d1) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Previous checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52313447743)

Isolated LAB v190 (b21c4716) still served 100% and main remained at 748e9ff6. All seven workflows passed on ab9da1fa.

- Six explicit synthetic reports were rejected as ambiguous on ab9da1fa, including “עשיתי מאה קילו לשמונה חזרות, הייתי באר פי אי שש” and “I did one hundred kilos for eight reps, I was at RPE six”. Two bilingual regression cases failed before the change.
- Recognize the phrase only after a weight with units and a count, immediately before RPE or RIR. Split transcripts wait for the score. At target 8 the expected next load changes from 105 kg for actual 6 to 97.5 kg for corrected 9. Two reserves yield 100 kg. A manual 101.25 kg stays selected. Fourteen negative examples still block missing units, incomplete or conflicting data, negation, goals and pain.
- Local Node ran 128 passing parser and load checks. Thirteen database tests were excluded locally and left for CI. See the draft for candidate results. Text fixtures cover recognition output and manual entry. No physical devices, microphone or dedicated external accounts were available. Signed-in acceptance still requires an approved matching LAB build.

## 2026-12-28 | Verifying the next automatic weight on reconnect

[Implementation and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a7ab597d7b30183b256328cde00537665f909c02) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Previous checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52323600755)

Isolated LAB v190 (b21c4716, including #140) served 100%. Main remained at 748e9ff6. All seven workflows passed on 9a0fb16d.

- With 100 kg × 8 at target 8, correct actual RPE from 6 to 9 offline. A simulated response confirmed the edit but returned an automatic increase to 102.5 kg or kept the previous 105 kg. The queue removed the correction even though the continuous estimate should be 97.5 kg. No live incident was observed.
- Direct set saves and queue replay now use the same calculation as the writer to check an automatic load in the immediate response. Keep an unconfirmed edit locally. A fresh matching server read acknowledges the reported set without writing it twice. Later independent revisions still follow conflict handling. Manual choices and holds for pain remain protected.
- Four regression cases failed on the parent. They cover continuous, 1 kg and 5 kg steps and an earlier correction that creates a three-set decline. A further check exposed stale unchanged automatic loads in all three step modes. All passed after the fix. Local Node passed 212 checks, with 13 database cases left to CI. A synthetic comparison of 21,168 combinations matched the previous writer's behavior, including 357 automatic updates.
- CI results are in the draft. The local test injected replies and simulated reconnect. No physical iPhone, Android, actual microphone or dedicated provider accounts were available. Signed-in acceptance of these changes still needs an approved matching LAB build.

## 2026-12-28 | Interrupted device cleanup before a second correction

[Queue and controller regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/95e1b02199201ea70fe40da8783bcf305e49aef7) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Parent CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52334586023)

Isolated LAB v190 (b21c4716, including #140) served 100%. Main remained at 748e9ff6. All seven workflows passed on 86a83443.

- Simulate a successful set save followed by a device storage failure during removal of the local entry. On the updated workout correct another 100 kg × 8 set offline from RPE 6 to 9 at target 8. Drop the correction response after commit and reload. The original controller recovered both actual ratings but left 105 kg on the next set. The earlier saved entry counted as a pending write and suppressed recalculation.
- Preview and replay now distinguish older matching entries from new edits prepared on the current revision. Replay still requires successful removal of each older entry before recalculation. The corrected next set shows 97.5 kg in continuous mode after a single correction write. Manual loads remain protected. Conflicts, duplicate keys, missing version evidence and failed removal cannot enable the new path.
- Two queue cases and a local controller simulation reproduced the failure on 86a83443. Local Node passed 215 checks plus the controller simulation with an in-memory server. Thirteen database cases were excluded locally. The draft records the full CI results including a controller test using the isolated training store.
- No live data or deployment changes. Physical phones, microphone and dedicated provider accounts were unavailable. Signed-in acceptance still requires an approved matching LAB build.

The [first CI run](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52345347987) passed the new controller test but caught a preview regression. Sorting tied timestamps before validation could throw on a missing key. A local replay regression reproduced the same error. Sorting now tolerates missing keys while the queue preserves the invalid entry for conflict review. All 217 local checks including the controller simulation passed after the change. See the draft for final CI.

## 2026-12-28 | Correcting the first of three completed sets offline

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/dbc3ecacb1a244e50aaf8352dc3f931acad3896a) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Parent checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52346370307)

LAB v190 (b21c4716, including #140) still served 100%. Main was unchanged at 748e9ff6. All seven workflows passed on 280e10f1.

- The earlier fix recovered adjacent corrections. For a correction to the first of three completed sets, preparing the edit still discarded the reference to the third set whenever any local entry remained. Replay could then accept the corrected effort while leaving an obsolete increase in the fourth set.
- Reproduce with eight repetitions at target RPE 8 and loads of 100, 98 and 96 kg. Record actual efforts of 9, 6 and 6. Interrupt device cleanup after saving the third set, correct the first to 6 offline, reconnect, lose the response and reload. The controller simulation on the parent preserved 100.8 kg. The corrected three-set decline now holds the fourth set at 96 kg. The three completed loads stay intact, and the correction is written once.
- Preparation and replay share the check for distinct older entries confirmed by the current workout. Replay still requires successful cleanup. Tests cover manual 99.125 kg, pending work, conflict, missing version, duplicate, failed removal and wrong source.
- Both the queue test and the in-memory controller simulation failed on the parent. After the fix 131 local checks passed. Fourteen database cases were excluded from local load tests. See the draft for the complete CI run including the isolated database controller regression.
- Synthetic data only. No deployment. Signed-in acceptance requires a matching approved LAB build. Physical devices, microphone input and external provider accounts were unavailable.

## 2026-12-28 | A second disconnect after device cleanup

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/8e53d78dbfe5dc6ff53278cb924528f9247601cc) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Parent checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52376982722)

Isolated LAB v190 (b21c4716, including #140) served 100%. Main was unchanged at 748e9ff6. All seven workflows passed on 8c098571.

- Save the first of four sets, interrupt local cleanup after server confirmation, then record two more sets offline. Use 100 kg for eight reps, target RPE 8 and actual efforts 8, 8 and 9. On reconnect, lose the second set's response and reload. The parent saved all three reports but left the fourth set at the original 20 kg even though the offline preview had allowed automatic adjustment.
- Preparation counted a locally retained report that was already included in the server version. It now uses the same verified sequence as replay when recording the intervening writes. The full queue still determines ordering and cleanup. After the fix the fourth set shows 97.5 kg, with three writes total and no device records left.
- Two queue tests and an in-memory controller simulation failed on the parent. All 92 local queue and simulated controller tests passed after the change. Coverage includes consecutive and alternating exercises, wrong owner, missing or inconsistent revisions, changed effort and preserved manual 99.125 kg. See the draft checks for the database-backed controller test and build.
- Synthetic data only. No deployment. Signed-in acceptance requires an approved build matching the draft. Physical iPhone and Android network transitions, microphone behavior and dedicated external provider accounts were unavailable here.

## 2026-12-29 | Partial performed sets during offline recovery

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9d7f6a82fa6b1663e76a378e75dec2a25aa3d0c4) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

Cloudflare reported isolated LAB v190 at 100% (b21c4716, including #140). Main was unchanged at 748e9ff6. Five PR and two push workflows passed on c0a0754b.

- In a synthetic live workout, log a zero-load first set and a second set at 100 kg, then manually choose 96.375 kg for the third. Queue a correction to the second set from RPE 9 to 6. Return null for the first set's weight or count. The previous client could write against that incomplete state or discard the queued correction on a matching but partial response. This was simulated. No live loss observed.
- Eight cases failed on the parent across initial reconnect, lost response, history and newer write response. A performed live set now needs both values before recovery can proceed. Numeric zero remains valid for weight. Unfinished sets and completed retrospective reports still accept explicit blanks.
- All 100 local queue tests passed. The nine focused checks also passed with stricter session assertions. A complete snapshot acknowledges the correction once without resending a saved edit, preserving the manual load. See draft checks for build and browser simulations.
- No deployment. Physical iPhone and Android network recovery, actual microphone and dedicated external providers remain unverified. These require devices, test accounts and an approved matching LAB build. Hold pilot expansion.

## 2026-12-29 | Conflicts during a direct workout save

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/5f97f1a82e821eb18dcd7086b3fd42f7af721bd6) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

Cloudflare reported isolated LAB v190 at 100% (b21c4716, including #140). Main was unchanged at 748e9ff6. Five PR and two push workflows passed on 46021d1b.

- In a synthetic active workout at revision 4, correct RPE 9 to 6 with a manual next load of 96.375 kg. Attach an older workout showing 88 kg to the rejected save. The controller replaced the confirmed view. An incomplete completion could also move the workout into history and increase the total. No live incident was observed.
- Seven cases failed on the parent. The active workout now accepts an attached session only on a 409 conflict for that workout with a newer revision, recognized state and consistent results. A finish also needs a timestamp and the existing finish checks. The queued correction remains until confirmed. The next matching read clears it with no second write. Valid newer changes, finishes and cancellations remain visible.
- All ten controller cases passed locally with a synthetic transport, in-memory storage and Node type stripping. All 100 queue tests passed. See the draft checks for the repository test harness and build.
- No deployment. Two physical devices, network transitions and external sign-in remain unverified without test phones, dedicated provider accounts and a matching approved LAB build. Hold pilot expansion.

## 2026-12-29 | Retrying a workout start after a refresh

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4d154fb5457b8e0a2880109134db0971d456d146) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

- Cloudflare reported isolated LAB v190 at 100% (b21c4716). On draft #158 at cfe7675f, eight synthetic start cases failed. A retry could reopen a completed workout, replace corrected RPE 6 with 9, or count one finish twice after it left the visible history. Rejected requests and unrelated or incomplete finishes could also change the display. This reproduced in client state only. No duplicate database write or live incident was observed.
- Start now checks the current workout and remembered revisions, completed set count and identity of a closed request. The controller ignores unverified attachments on rejected starts. A validated follow-up conflict still shows the newer correction without confirming a missing score. A previously counted finish outside the history window stays out. The memory covers up to 100 closed IDs for the mounted account.
- Locally, all 12 new controller cases, 10 previous direct-save cases and 100 queue tests passed using Node type stripping, synthetic transport and memory storage. The checks above cover the repository harness and build.
- The candidate remains undeployed. Real network interruptions across iPhone and Android and external provider sign-in remain unverified without test phones, dedicated provider accounts and an approved matching LAB build. Hold pilot expansion.

## 2026-12-29 | Applying a next-set recommendation

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/37066d28a2198a682c26989b1e2fdfb7a8e2fe61) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

- LAB was v190 at 100% (b21c4716). On draft #158 at 9757c431, ten simulated successful PATCH replies failed the checks. Applying a suggestion could display an old weight, replace corrected effort or change the manual 96.375 kg on a second occurrence of the same exercise. No live incident or database corruption was observed.
- The explicit nextLoad action now checks the active workout, revision and complete reports against the expected single change calculated from the confirmed source. A valid newer manual edit from a 409 remains visible. After a stale response, a fresh read showed the correct weight without repeating the write.
- With 101 kg for eight reps at actual RPE 6 and a target of 8 for eight reps, the controller accepted 106.05 kg in continuous mode and 105 kg with the selected 2.5 kg increment. All 13 new controller cases and 100 queue tests passed locally using Node type stripping and synthetic data.
- No deployment. Physical phones and dedicated external test accounts are unavailable. Testing recovery on iPhone and Android and external sign-in still needs a matching approved LAB build. Hold pilot expansion.

## 2026-12-29 | Reopening a set during two interrupted syncs

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/6032ed30af3d749e4846c5ee3029d4272f7648c9) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

- LAB remained on v190 (b21c4716). On 7ad3e0f4, queue reports could disappear from the local workout view while still safely stored. Record a set, go offline, save another set and the first target for a second exercise, then undo the recorded completion. Allow just one write through. Log the second exercise's next set at target 9, actual 7.5, 36.125 kg manual, pain 4. Allow one more write. The target now defaults to 8, and a pending undo left the local view unable to confirm the override. All three new queue tests returned no pain instead of 4. No live incident or data loss was observed.
- The device now retains the evidence for an unchanged set reopened before or after a completed set in the other exercise. It verifies the workout revision, distinct rows, targets and reopen markers before projecting the later report. These records do not authorize a server write or a load adjustment. Older records without the evidence still require reconciliation.
- All 103 local queue tests passed using synthetic data. A separate local simulation of two exercises with different completion, undo, correction, blank target and interruption orders found 116 mismatches in 7,500 cases before the change and zero after. This check covered the displayed completion and effort of pending sets and the final queue. The controller regression also checks the final history and write count in CI.
- No deployment. Two disconnects on physical phones, device persistence during suspension, external sign-in and Google Calendar remain unverified without a matching approved LAB build, test phones and dedicated provider accounts. Hold pilot expansion.

## 29 December 2026 | RPE corrections and a matching manual weight

[Fix and tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a2d34e2e17a6ab62ab2f363781edf67ee1aa6e63) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Prior CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52508690347)

- On a19c5a66, correct actual RPE to 6 at a target of 8 while another device manually selects the same 96.375 kg. The stored set retained the manual choice. The recovered form incorrectly labelled it automatic or planned, and a lost response left a conflict even when the server already held the corrected effort. All four synthetic variants reproduced this on open and completed sets. No live data loss was observed.
- Recovery now keeps the manual source for the identical weight. The draft stays pending until the effort matches. A different weight still requires review and the effort stays paired with the original performed load. Neither the calculation nor the server write policy changed.
- All 32 selected draft checks passed in a hosted JavaScript simulation using the draft, merge and set update functions with synthetic inputs. CI runs the full Node tests and builds. Physical iPhone and Android recovery after suspension, external providers and signed-in testing on the matching build remain open without available phones, test provider accounts or an approved matching deployment.
- Main remained at 748e9ff6. Isolated LAB v190 (b21c4716 including #140) served 100%. No deployment or merge. Hold pilot expansion.

## 29 December 2026 | Offline queue after a lost RPE correction

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/8b6cbebe0e53f92e3d1c142319f2fbcb65b3662f) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52518456788)

- On 45915d5b the separate offline queue still reported a conflict after a saved effort correction lost its response and another device marked the same performed weight as manual. With target 8, actual 6 corrected to 9 at 100 kg and the next set manually set to 96.375 kg, the queue retained the edit. The persisted form recovery fix alone did not clear it.
- Reproduced on active and completed workouts with both automatic and planned loads in a hosted JavaScript simulation using selected queue and training functions. All four cases now acknowledge once without a second write. Different weight, effort, reps, pain, completion, owner, insufficient version evidence and combined edits still require review. The exception only covers a stored snapshot at least two revisions later. Direct PATCH confirmation and the evidence required to adjust a later set remain strict.
- Added a controller test with synthetic storage, a committed write followed by a network error, another client's manual choice and a fresh mount. See CI for the Node suite and build. No physical iPhone or Android, signed-in matching LAB deployment, live microphone, provider sign-in or Google test calendar was available for end-to-end verification.
- Baseline remained isolated LAB v190 (b21c4716, including #140) at 100%, main 748e9ff6. No merge or deployment. Hold pilot expansion.

## 29 December 2026 | Competing effort edits at the same weight and rep count

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a50173445f01888b5fee3c14b96f5194f3d1695c) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52539252061)

- On 77eaef8b, without a recoverable device draft, change actual RPE from 8 to 6 at 100 kg × 8. Before autosave, refresh with the other client's RPE 9. The form still proposed an automatic write of 6, including a next-load adjustment for a completed set. Weight and reps were unchanged, so the existing review did not trigger. No live user records were accessed.
- Compare the original, local and incoming effort, treating a deliberate clear as an edit. Hold autosave only for competing edits or the existing review conditions. Show the saved effort in the exercise's scale and preserve the local entry for explicit confirmation. Matching receipts and ordinary corrections remain supported.
- A hosted JavaScript simulation of the form decision, merge and autosave functions reproduced eight competing edits across open and completed sets. All eight held after the change. Six controls covered matching, local-only and server-only values. The component tests exercise the debounce, Hebrew RPE and English RIR, an explicit save and both automatic and manual next weights. See CI for the test suite and build.
- Main 748e9ff6, isolated LAB v190 at 100% (b21c4716 including #140). No merge or deployment. Physical two-phone recovery on iPhone and Android, microphone and provider sign-in and Google test calendar remain open without connected phones, dedicated provider accounts or a matching approved LAB deployment. Hold pilot expansion.

## 29 December 2026 | Competing manual loads and counts

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4a3b20dacc982cec4962d200ef70ddb1e0906389) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52550243311)

- On adab7a72, edit 100 kg to 101.25 kg with no recoverable device draft. Another client saves 96.375 kg. Refreshing before the debounce produced an autosave of 101.25 kg against the new revision. A different local rep count could also overwrite a correction or become paired with a newly reported effort without review. The previous effort-only check did not cover this. Synthetic data only.
- After merging, pause autosave for competing performance edits. Show the saved weight, count and effort next to the local fields. A manual load edit alone cannot claim the old effort on a later refresh. Explicit confirmation is available. Matching receipts and unrelated edits still reconcile.
- A hosted JavaScript simulation using the form's refresh decision, merge and autosave functions reproduced ten cases across open and completed sets, including choosing the original weight manually, changing counts and adding a remote effort. All ten held after the fix. Added component coverage for reconnect, another refresh, explicit confirmation through the test store, preserving the manual next weight, matching counts and a separate pain update. See CI for the full suite and build.
- Isolated LAB v190 (b21c4716 including #140) at 100%, main 748e9ff6. No merge or deployment. Physical iPhone and Android recovery, microphone behavior and dedicated external sign-in and calendar accounts remain unverified without phones, test provider access and an approved matching build. Hold pilot expansion.

## 29 December 2026 · Simultaneous corrections to pain and target effort

[Code and eight regression cases](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/737d53eef2cb0c0c535f2f29af32ac21ed0e356a) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

With no cached draft, a completed set edited on two clients could silently lose the server's reported pain. Start with 2, clear the local selection, then refresh with a server value of 7 before the debounce. A similar conflict occurred on open sets when both clients changed target RPE 8 to different values (7 and 9). The previous guard covered actual effort, load and counts.

A hosted JavaScript simulation of the merge and autosave decision on 048772b9 reproduced four pain overwrites and one target overwrite. The change held all five for review and left two matching receipts clean. Distinguish zero from no report. Show the saved target in the selected RPE or RIR scale. The CI fixtures also check a subsequent actual-effort correction, explicit save and a manual next load of 92.5 kg.

Synthetic data only. Main 748e9ff6 and isolated Worker v190 at 100% (b21c4716 including #140) unchanged at preflight. No release. Actual device recovery, microphone and external provider checks still need physical phones, dedicated test accounts and an approved matching build.

## 29 December 2026 · Confirming workout completion after a lost response

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/16a7c6cc8ec95f3f254cd5dc387ab80173f14e1e) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

On 9aa93779, finish a synthetic workout with one completed bench set (96.375 kg × 8, actual RPE 9). Remove the finish timestamp from the response, or lose the response and remove it from the history entry. Both paths accepted the incomplete summary. A different start, changed initial pain and an incorrect planned count could also pass despite unchanged set details. This was reproduced with altered responses. There is no evidence that the live server sent these values.

A simulation of the controller and row checks accepted eight inconsistent summaries before the fix. All eight now wait for a valid read. Complete receipts, later revisions and different valid final pain scores retained their distinct review outcomes. The guard checks the planned count against returned strength sets, allowing a later revision to change the plan. Follow-ups on retrospective entries keep their existing validation.

Sixteen controller tests exercise both direct and lost responses with the synthetic training store. A valid refresh must confirm the workout without another finish write. CI and mobile emulation results are tracked in the draft. No physical device or external provider checks were possible without phones, dedicated test accounts and an approved matching build. Main 748e9ff6 and isolated LAB v190 (b21c4716 including #140) unchanged at preflight. No merge or deployment.

## 29 December 2026 · Reopening the app with an outstanding offline set

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/0f5682884e0bf9a0361cc1a6f564d4f3bff684a7) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

A device lost the response to a set save. A second client finished the workout. On reopening, the first client had no prior session to compare against. At 87d0572d matching set values in an incomplete history record were enough to delete the pending device entry. An inflated revision could then prevent the correct history from being accepted.

A hosted JavaScript simulation using the queue reconciliation and snapshot checks acknowledged all nine altered history fixtures before the change. Afterward all nine retained the pending report. A valid history receipt still cleared it without a write. Synthetic reports only. This does not establish that the service returned malformed history.

The queue and finish controller now share the live summary check. A reopened client verifies times, pain score ranges, work counts and live origin. Without the prior snapshot it cannot detect substitution of an otherwise valid start time or initial pain score. Only incomplete history entries associated with pending sets are held out of the refreshed view. The controller raises the sync warning and waits for a valid read. An unrelated active workout can still sync. Ten remount cases and a mixed workout case cover these paths. Existing history fixtures include the required finish data.

Isolated LAB v190 (b21c4716 including #140) at 100%, main 748e9ff6 at preflight. No merge or deployment. Physical phones, microphone capture and external account and calendar checks remain open without connected devices, dedicated test accounts and an approved matching build.

## 29 December 2026 · Offline edits in the WebKit pilot

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f441db91f11bbde4fb46904304c900af8e7949ab) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

At 1b702439 the offline notice told a trainee editing an already completed set to finish it again, in both languages. The action offered was to save the change. Comparing the rendered text expressions reproduced the mismatch. Four component cases distinguish editing a completed set from logging an open set and require explicit confirmation before queueing.

Both WebKit jobs skipped the Chromium-specific sync script. The built pilot now covers the following narrower case inside its WebKit mobile journey in Hebrew and English.

1. Complete four sets. Disconnect the browser context and dispatch the offline event. Correct the third actual RPE from 6 to 9 at target 8 and 58 kg. Require the local pending label and a disabled finish action.
2. Read the actual browser IndexedDB queue and require one correction and no outgoing write. Leave the document before reconnecting.
3. Reopen, require one PATCH and one version advance, an empty queue, four completed sets and the fourth manual 57.125 kg load. Check the corrected history after signing back in.

The journey uses Playwright WebKit with an iPhone 13 profile on Linux, a local Worker and disposable synthetic data. It does not validate native connectivity event delivery, physical iOS, Android or external accounts. The extended Chromium queue suite remains separate. Live isolated LAB v190 (b21c4716 including #140) unchanged at preflight. No merge or deployment.

## 29 December 2026 · A cleared weight must stay distinct from zero

[Code and tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/adde644b4f7be75bc81b89db505efedbde7b85b3) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

At dde77245, clearing a 58 kg load and leaving the field produced a disabled save button with no field error. Offline, the status still instructed the trainee to finish the set. The hosted JavaScript reproduction ran the extracted input hook with simulated state. A blank gave null and invalid=false, a trailing comma gave null and invalid=true, and explicit zero gave 0 and invalid=false. The server already rejects a missing load.

The row now marks the cleared weight after blur, links the localized message to the field, and checks for a missing weight inside the save handler. It never infers zero. Four synthetic component cases cover online and offline editing in Hebrew and English, including an explicit zero and the absence of an incomplete write. The built mobile journey clears the fourth automatic load, checks the error and disabled action, then enters 57.125 kg and verifies the manual load through completion and history. See the draft for commit-specific CI results.

Preflight confirmed LAB v190 at 100% (b21c4716, including #140) and main 748e9ff6. No merge or deployment. Mobile profiles cannot verify physical keyboard or screen reader behavior. Physical iPhone and Android checks and external sign-in and calendar acceptance remain open without connected devices, dedicated provider accounts or a matching approved LAB build.

## 30 December 2026 · Starting without a prescribed load

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e31de5a8985400743c50cafbfee0dfb5894c4999) · [Draft and CI](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

At 5c055452 a plan with weightUnspecified=true stored 0 as its numeric placeholder. Running the extracted session initializer and save guard in JavaScript with two synthetic sets showed 0 and an enabled completion action even though the trainee had never chosen a load. An explicit zero produced the same result. This could put an unintended zero into workout history and suppress the next recommendation.

New sessions now start these results with null while preserving the original prescription. The extracted guard blocked completion for the missing load and still accepted zero with a false or absent flag. The row links Hebrew or English instructions to the empty input without raising an alert on first render. Existing sessions and history stay unchanged because a previously saved zero can be intentional.

The synthetic store and component tests check the blocked click, an intentional zero, 60 kg × 8 at RPE 6 against target 8, the resulting 63 kg suggestion, and queue matching before and after the write. A separate control starts from a prescribed zero. These cases simulate handlers and queue state. They do not establish physical keyboard or screen reader behavior. See the draft for results on the tested revision.

Preflight found isolated LAB v190 at 100% (b21c4716, including #140) and main 748e9ff6. No merge or deployment. Physical iPhone and Android checks and real provider acceptance still need devices, dedicated provider test accounts and a matching approved LAB build.

The [initial run](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52635012780/job/162882507958) passed all five new tests. Seven import journeys shared an assertion that every prescribed numeric field became an initial result. The revised check derives the expected load from the source plan, distinguishes omitted loads from explicit zero and compares all untouched rows after saving and reopening a coached workout. Prescription, access and warmup checks remain in place.

## 30 December 2026 · Adding and removing sets and changing exercises

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/0c3c3cf38a57b17ec6a1ee1a7d2038355ce5701f) · [Draft and CI](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

At 19bf7e25, opening a workout without a prescribed load correctly left the weight blank. The last untouched row could no longer be removed because the eligibility check compared null with the numeric placeholder. Adding a set or confirming a different exercise reintroduced a prefilled zero.

Reproduced with the extracted TypeScript logic in JavaScript using synthetic two-set inputs and a stub occurrence resolver. The removal check changed from false to true for an untouched blank. The extra set changed from zero to null for an unspecified load and stayed zero for an explicit zero. Both replacement rows changed from zero to null. The original prescription remains intact. Legacy placeholder rows remain removable under the existing guards.

The store tests cover both starting loads, reload, correcting RPE 6 to 9 at a target of 8, protecting a manually selected zero from recalculation and deletion, and reloading a coach-approved replacement. Only independent plans permit set count changes. See the draft for results by revision.

For physical acceptance, add and remove an untouched set on a synthetic independent plan, then confirm a coach-approved alternative on a separate test account. Verify a blank input, the localized zero hint and disabled completion until entry. Physical iPhone and Android devices and external test accounts are unavailable. Isolated LAB still served v190 (b21c4716) at preflight. No merge or deployment.

## 30 December 2026 · Independent plan opening weight

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/d517d71f5ee09dcc96ba75f1ae6e0bb48fed8733) · [Draft and CI](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

At 889cadb5 the independent plan editor explained zero weight but exposed only sets, amount and effort as decimal fields. The same gap was present in #140. The editor could change warm-up loads but could not specify or clear the working load. A synthetic edit passed directly to the old update handler also left a 45 lb per-side source value attached to a 20.5 kg edit. The extracted load validator rejected the mismatch.

The independent editor now uses the existing opening weight field. A kg edit updates the source value in its original unit and preserves the per-side or total basis. The same synthetic edit passed the extracted validator. Blank means enter the weight in the workout. Zero means no added weight. Existing program access checks and active workout snapshots are unchanged.

The component tests exercise the editor and decimal input handlers with simulated React state and a synthetic database. They cover invalid comma grouping, Enter, blur, a repeated exercise, individual effort targets, per-side pounds, empty input and zero through the next workout start. See the draft for results by revision.

For physical acceptance, use an independent test account in both languages on iPhone and Android. Edit the second occurrence with the decimal keyboard, save, reopen the plan and start a workout. Verify that only that occurrence changed, that the keyboard does not obscure Save, and that blank and zero are distinct. Devices and provider test accounts are unavailable. Isolated LAB still served v190 (b21c4716) at preflight. No merge or deployment.

## 30 December 2026 · Previous performance in the next workout

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e5b52bda0d9b244004c77fff01add3ebda73e1f1) · [Draft and CI](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

At 8236de02 the previous-set line for a loaded carry showed 30 seconds and RPE 7 but omitted the reported 12.5 kg. A retrospective set with eight repetitions and RPE 7 disappeared entirely when the weight was missing. The same happened to a recorded 57.5 kg with no rep count.

Reproduced with the extracted display expression and synthetic values. After the change the timed summary shows 12.5 kg alongside the duration and effort. The two partial reports retain their recorded values and identify the missing field. An effort-only report shows only effort. An explicit zero remains visible. The display reads the existing matched result and makes no changes to current inputs, historical records or load calculations.

The Hebrew and English component regressions use simulated React state. They cover seconds, minutes, pounds, per-side loads, RIR zero, partial retrospective entries, a skipped set and an older report that must never fill a gap. See the draft for results on the tested revision.

For physical acceptance, inspect a synthetic timed carry and a partially logged prior set on narrow screens in both directions. Check wrapping and reading order with the keyboard open. Physical iPhone and Android devices and external test accounts are unavailable. Isolated LAB still served v190 (b21c4716) at preflight. No merge or deployment.

## 30 December 2026 · Saved automatic loads after a correction

[Code and component tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/07c05c2c6f28844e29c929c7f7db52f745175bc3) · [Draft and CI](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

In a synthetic workout, 100 kg for eight reps at RPE 6 with target 8 left 105 kg in the next field. Clearing actual effort or adding pain invalidated the estimate. A correction to RPE 10 with automatic updates disabled left the same saved value despite a current estimate of 95 kg. On aad99f06 the row omitted the warning offline with an empty queue, while the guide pointed to a different occurrence, or both.

The first open row now checks a saved automatic weight in those cases. It preserves the input, suppresses new numbers offline and leaves queue-specific notices intact. Online the trainee can explicitly select a valid updated estimate. A compatible load, manual choice or recorded effort does not trigger the extra warning.

Local Node simulation exercised the extracted row decision with the load calculation. Nine warning cases failed before the change and all 18 cases passed after it. Six Hebrew and English component tests use simulated React state to cover those combinations and explicit refresh. See the draft for results on the tested revision.

For acceptance on physical iPhone and Android, repeat with a synthetic account, alternate two instances of the same exercise and disconnect after the correction has synced. Verify the warning beside the unchanged field, restore connectivity and check that only an explicit selection applies the revised estimate. No connected devices or dedicated external accounts were available. Isolated LAB remained at v190 (b21c4716) before the change. No merge or deployment.

## 30 December 2026 · First workout target after clearing a personal plan goal

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/d0185a3b8c7a7056a8e1529a5665e856d00563c5) · [Draft and checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

On 89b964ce, clearing the common effort field in a personal plan saved a separate blank for each set. In a new workout the first target of 8 then applied only to set one. At 100 kg × 8 and actual RPE 6 the second set had no target in the offline view and no online estimate.

Clearing the common field now removes the overrides. The editor sends an explicit null for a previously stored array because omission would keep the old values. An individual blank entered separately still takes precedence. Existing workouts, coached plans and stored arrays are unchanged. To reset a previously saved all-blank array, set a common goal, clear it and save the personal plan before starting a new workout.

Local Node simulation used the editor update and submission expressions, plan parser, preview and queued projection with synthetic data. Six of 14 cases failed before the fix. All 14 passed afterwards across RPE and RIR, including resizing, re-entering a target and preserving individual blanks. Three regressions in set-line-completion.test.mjs cover simulated component input and the test database. Check the draft for CI results.

For device acceptance, clear the common target, save, reopen and start a workout. Set target 8 and report the example above. Confirm 105 kg, then 97.5 kg after correcting actual RPE to 9. Repeat with a manual 101.25 kg and verify it stays selected. Disconnect on the first report and check the second target, then reconnect and verify one saved report. No physical iPhone, Android or dedicated external test accounts were available. Isolated LAB still served v190 (b21c4716) before the change. No merge or deployment.

## 30 December 2026 · A draft response between touch release and click

[Change and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e336b535d17bd3805b0c08045992cb616691860c) · [English WebKit failure](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52693219655/job/163076914167#step:8:1) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

On ff7097fb, WebKit at 390 px saw touch pointerdown, no click, one draft PATCH and no completed first set. The test stopped after 20 seconds. The Hebrew job passed. The log did not record pointerup or the precise response timing, so the cause of this particular miss is unconfirmed. The pilot now distinguishes pointerup from pointercancel in failure diagnostics. It still requires a single native tap, a click and one persisted completion.

An extracted-handler simulation exposed a timing gap. A draft acknowledged just after touch release could update the row immediately. One acknowledged while pressed could update it 100 ms after release. Both published before a simulated click at 250 ms. With this fix both waits last until click, including the implicit pointerleave. Without a click the wait ends after 450 ms and only the draft is released. The existing 2.5 s cap for a lost release remains. Completion still requires the click and the current account, session, version and field checks.

Three component regressions use simulated time for both response orders and missing click. The mobile jobs use emulated devices and synthetic accounts. Physical Safari and Android timing still need a matching approved LAB build and devices. Test one tap while a draft is being saved and a separate canceled gesture, then verify the set count and next weight after reloading. Isolated LAB remained on v190 (b21c4716). No deployment or merge.

## 30 December 2026 · First effort goal after an offline set

[Candidate change](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/82feac176db8d62006a527a8b79da674c421cf14) on [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158), starting at 0660fdff. Isolated LAB still served v190 (b21c4716).

Start a personal bench exercise with three sets of eight at 100 kg and no goal. Queue the first set without a goal. On set two enter target RPE 8 and actual 6, then correct the actual to 9. The offline view used to synthesize three explicit blank targets. This suppressed the live estimate for set three even though saving the second set would establish a shared goal.

A focused simulation of the projection and load functions with a synthetic pending row reproduced missing previews for actual RPE 6, 8 and 9 on both effort scales. After the change these showed 105, 100 and 97.5 kg, matching the unqueued control. Explicit per-set blanks continued to suppress the estimate in all six control cases. The queue matcher and exercise context were stubbed in that simulation.

The regression suite exercises the set editor and store with synthetic accounts in Hebrew (RPE) and English (RIR). It checks that previewing writes nothing, the saved goals are [null, 8, 8], replaying twice makes only two writes, and a manual third weight of 96.375 kg survives. A separate control protects explicit blanks. See the draft for CI results. This sequence still needs physical iPhone and Android checks on an approved matching build. No device or external account was connected.

## 30 December 2026 · Active workout set counts on reconnect

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/021b6bbd4224c4feff70a7790c60fc00f9eb7e46) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Parent checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52701618183)

On 261740b6 a simulated active workout with one completed row out of three passed the response and row checks when the summary said zero completed, two planned, or either count was absent. This could make the resume banner disagree with the rows and let replay advance on an inconsistent response. The defect was reproduced with injected data only. There was no observed loss on LAB.

The controller now checks both counts against the strength rows on initial load and refresh, as well as on active training replies including HTTP 409. It excludes cardio and separate warm-up rows, as the store does. An extracted JavaScript simulation with mocked HTTP rejected all four malformed summaries after the change and accepted the matching totals. This check covered the response and read guards, not IndexedDB.

Eight additional synthetic controller cases cover direct save, replay, conflict and bootstrap. They check that pending records stay on the device, the prior workout stays intact and a clean refresh converges without a duplicate write. See the draft for CI results. Isolated LAB still served v190 (b21c4716). On physical iPhone and Android, verify the resume count after reconnecting and reopening with two queued sets. Devices and an approved matching deployment were unavailable.

## 30 December 2026 · Keep the original pain score during active workout recovery

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/587219736b6c8bb8d20e5749b0cff7ac862f898e) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

On [7c4a7850](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/7c4a78500b016a8f7c9bc30215e3685e224c897a), a synthetic refresh could change the initial pain report from 3 to 0 while retaining the workout ID and all set counts. This could remove the hold on the next weight estimate. Some conflicting responses could also replace the confirmed start time or treat an already finished record as active. No live incident was observed.

The controller now validates the start time and score on live workouts, rejects retrospective or finished data in active replies and compares both start fields to the last confirmed snapshot of the same workout. This also covers a newer HTTP 409 during queue replay. A first read on a new device can validate the values but has no prior snapshot to detect a different valid score.

An extracted V8 simulation of the row and summary checks accepted ten inconsistent inputs on the parent and rejected all ten after the change. The matching workout passed both times. This simulation did not run the network or device queue. Controller regressions exercise start, bootstrap, direct save and replay, checking that a clean refresh keeps the original score and the weight hold without duplicate writes. See the draft for CI results.

Physical iPhone and Android checks still require devices and an approved matching build. Use a synthetic workout with an initial score of 3, queue two sets, reconnect and verify the start, score, set count and absence of an automatic load. Isolated LAB remained at v190 (b21c4716).

The [first CI run](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52747948625/job/163257341117) passed all ten new recovery scenarios. The history correction fixture copied an end score of zero from a completed workout into its active workout. This stopped 43 tests at setup. The active fixture now uses null for the end score, matching the store, while the completed workout keeps its reported zero. The active guard and existing assertions are unchanged.

### Recovering a queued set after closing the tab · 30 December 2026

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a8d13a9e2ce4323af54513060a733b032208c5a9) · [Draft and CI results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

On 32526832 a synthetic fresh read changed the initial score from 3 to 0 or moved the start back one hour. In both cases the queue requested a write with automatic load calculation for an active workout. A matching set in completed history also cleared the only device copy under either mismatch. This reproduces a client decision using simulated responses. It does not show a live incident or a server issuing a weight.

New pending sets retain the original start time and initial pain score with the owner-scoped local record until cleanup. Neither field is added to the PATCH. Before processing any set, compare the workout with every available start in that batch, including when a legacy set comes first. Hold a conflicting active view for refresh. Withhold conflicting history from display and version tracking so the next clean read can confirm the saved set once. Older records with no start evidence still work but cannot detect a valid-looking substitution on their own. A device without a pending record or previous snapshot has the same limitation.

Both new mixed-queue regressions failed on the parent. All 110 queue tests passed locally after the change on Node 24.24.0. Controller tests cover reopening, the hold on weight suggestions, recovery on one valid reply and history cleanup without a duplicate write. See the draft for hosted results.

Isolated LAB still served v190 (b21c4716). Physical iPhone and Android checks await devices and an approved matching build. On each, use a test account, queue a set offline with initial pain 3 and actual RPE 6 against target 8, close and reopen online, then verify the score, weight hold and one saved set in history. Real microphone, sign-in provider and calendar checks require dedicated test access.

The [first CI run](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52757942173/job/163291048868) passed the new controller cases. Both language variants of a comparison test created a queued set with no start time and supplied a time only on completion. The fixture now starts the workout with the same timestamp and score used in history. HE and EN assertions also verify that a different start or pain score hides the unrelated server values.

## 30 December 2026 · Warm-up pain and incomplete workout replies

[Change](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/400217aba7088fafe9801ea92721b7115a33429a) on [f97247e5](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f97247e5f50e79794be8aca0a8ab53c7a62f3744) · [Draft and hosted checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

In a synthetic workout, pain 2 during a 55 kg warm-up held the next load after 100 kg × 8 with target RPE 8 and actual RPE 6. On the parent, removing the warm-up results, returning an empty list or sending pain as a string allowed a 105 kg suggestion. A null row threw while reading pain. Incomplete history could also acknowledge a pending work set. These are simulated responses. No live incident was observed.

The client checks the warm-up count and report fields before accepting an active workout or history for replay. A replacement exercise may legitimately clear its original warm-ups. A direct warm-up correction must confirm exactly the next active revision and preserve the other reports, including manual loads. A fresh read with no comparison snapshot cannot detect every plausible substitution or an omitted optional score.

The new queue test failed on the parent. All 111 queue tests then passed locally on Node 24, including nine malformed variants and a single acknowledgement on complete history. The added swap control also passed. Controller tests simulate seven inconsistent correction replies followed by a clean refresh. See the draft for hosted results.

Isolated LAB remained on v190 (b21c4716). On an approved matching build and test accounts, verify recovery on physical iPhone and Android after interruption, confirm the prior pain hold and manual weight, then confirm one work set in history. Devices and dedicated external provider accounts were unavailable here. This exercise did not verify real voice capture, sign-in or Calendar.

## 30 December 2026 · Reconnecting with a confirmed active revision

[Change](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/c244c2cff823aecf72ea473ae7443dc0d701e74f) on [18464d68](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/18464d68ae77b4dcbb801e597323c2be635f7ebb) · [Hosted results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

A structurally valid response can still contradict a known report. With warm-up pain 2, target RPE 8, actual 6 and a manual next load of 96.375 kg, the test queued a correction to 7.5 offline. The synthetic server returned the same revision with one change to warm-up pain, actual RPE, target RPE, weight or its manual marker. The previous client accepted all five reads. In the missing-pain case it sent a PATCH, kept the correction pending and displayed a workout without the confirmed score.

Every server edit advances the revision. The controller now compares reports with the last confirmed workout at that same revision before replay. A contradiction preserves the queue and rejects the refresh. A clean retry applied the correction once, kept the pain hold and manual choice, and emptied the queue. A newer revision from another simulated device still updated the manual load.

All five negative tests failed on the parent and passed after the change with the local Node 24 controller harness and synthetic responses. The newer revision control passed. CI runs the same cases against the repository test store. The comparison needs an existing confirmed snapshot. A cold start cannot infer omitted optional scores from a revision alone.

LAB remained v190. Physical iPhone and Android recovery still needs devices, test accounts and an approved matching build. Repeat the offline correction after backgrounding the app and confirm a single saved edit, the manual next weight and the pain hold. No live account, microphone or external provider was used.

## 30 December 2026 · A disputed offline set after another device finishes

[Fix f69db23b](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f69db23b8832177ce5080635c99357bf5ffd1421) on [8316f167](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/8316f167d4f0ecf3c3795c1a064d310cbdbfa7b5) · [Hosted results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

A synthetic device queued 96.375 kg × 8, target RPE 8, actual 6 and pain 2. A completed workout conflicted with that report. A later history response matched the offline copy but still carried the same revision as the conflicting finish. In all four reproductions the old controller removed the queued set. The variants changed actual effort, manual weight, pain or target effort. This reproduces a client failure under contradictory responses. It does not show that the live server sent those responses.

The mounted controller remembers a complete history receipt while the account has an unresolved report for that workout. It excludes contradictory copies of that revision from both display and acknowledgement. Other workouts can still sync. Two contradictory reads kept the exact device revision. A matching newer history revision cleared the queue without a write to the completed workout. In the manual weight case another active workout synced exactly once.

All four regression cases, six active reconnect controls and 111 queue tests passed locally on Node 24 with a synthetic controller harness. The comparison needs a previous receipt in the same mounted account. A fresh tab cannot compare two responses seen in different tabs. Physical iPhone and Android recovery still needs an approved matching build and test devices. Check backgrounding and reconnect after a second device finishes, including a manual load and correction. No live accounts or providers were used. Isolated LAB remained at v190.

## 30 December 2026 · Training on browsers without AbortSignal.timeout

[Fix dc1564e3](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/dc1564e3ab816a684ba59b73984ca1e79ceaf222) on [f7cc59a9](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f7cc59a91f119a72775272e2a8cf32088d3b09fc) · [Hosted results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

In a simulated browser with AbortController but no static AbortSignal.timeout, the training bootstrap failed before fetch. When the method was removed only after startup, a manual save never reached the server and looked like a disconnect. All three new controller tests failed on the parent. This is a compatibility reproduction with synthetic data. No production failure was observed.

The controller keeps native timeouts where available. Otherwise it uses one cancellable timer through response parsing and any compatibility reads. It clears the timer after settlement and aborts unfinished sibling requests on denial. A write has its own deadline so a foreground refresh cannot interrupt it.

On Node 24 the local controller harness loaded and saved 96.375 kg at actual RPE 6. A simulated timeout after commit left one queued report, which cleared on reconnect with exactly one total PATCH. A 401 during the four compatibility reads cancelled pending siblings and left the workspace signed out. [Initial CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52831417601/job/163541837906) caught two failures when the bootstrap function received a deadline and foreground controller directly. [ed577ce0](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/ed577ce0cfccfa5c34556e72de1ff109c8a22c5b) restores that interface and scopes the timer inside it. All 137 local checks passed, including 13 network checks using Node TypeScript stripping. The Chromium conflict journey now disables the static method in one context per language through offline sync, finish and history reload.

LAB remained v190. The simulation requires abortable fetch. It cannot establish physical iPhone or Android compatibility, background timer behavior or external provider readiness. Verify on a matching approved build with dedicated test accounts and physical devices.

## 31 December 2026 · Reconnect during a live set save

[Fix b90c097c](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/b90c097ce4255bfaae6e35e4fbeb0d368299fa0d) on [e9ab47fd](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e9ab47fdf78c9a20a98d47b2c04c0f424cf488f4) · [Hosted results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

A connection can return while the live set PATCH still holds the write lock, even without an earlier offline event. On the parent, two simulated online events followed by a network error left both the unsent set and the lost receipt waiting for another refresh. Two of seven local event cases failed. The hook now remembers the reconnect during the write and requests the existing owner-checked refresh after unlock if the save went offline and the browser is still online.

All 33 local hook and network checks passed with simulated storage and HTTP. These include the two failures, success, access denial, a full disconnect and reconnect, no reconnect, and a second disconnect. The browser regression in smart-sync-browser.mjs exercises both outcomes in Hebrew and English with synthetic data. Within eight seconds, before the background retry, expect a fresh read, a second PATCH only for the uncommitted write, one server revision, manual 96.375 kg and RPE 6 preserved, and an empty IndexedDB queue.

Cloudflare still reported LAB v190 (b21c4716). This candidate was not deployed. Browser events cannot establish physical iPhone or Android network handoff behavior. Repeat with dedicated accounts on an approved matching build and check finish and history after switching networks. No physical devices or external provider sessions were used.

## 31 December 2026 · Workout recovery when a read ignores cancellation

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/3c07e0260e8114837b365dd26f113094e15b4b66) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/169110d39636301fc90df07d69d612a8f15a45e8) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

With one manual set pending, a simulated transport or response reader ignored abort. The workout stayed busy beyond the 3.5-second offline refresh deadline. A new owner check could not start. All four local controller cases failed on 169110d3. The fix stops waiting at cancellation for each training GET and its response body. Checking the replies independently keeps an HTTP denial or a different account on another split read from being treated as an ordinary disconnect. The write path still waits for settlement.

All 37 local checks passed with simulated HTTP and storage on Node 24.24.0. The four regressions cover a stuck fetch, stalled JSON, a stalled 403 body and partial results from another account. No write occurred before a fresh authorized read. The pending 96.375 kg manual set at RPE 6 then replayed once, and the late result did not replace it. The Chromium scenario holds a successful GET open across a simulated page restore and requires a new 401 check before releasing the stale response.

Cloudflare still reported isolated LAB v190 (b21c4716). Browser events and fake timers do not establish device behavior. Physical iPhone and Android network switching and app restoration require dedicated test accounts and a matching approved LAB build. No live provider session, merge or deployment.

## 31 December 2026 · Switching accounts during a broken workout read

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/33fe341f5e15726444cbc2c374e925ce1834a0e6) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/ab362b874baa2296e9fbd55b76bf896077b6be1f) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

A synthetic split read returned another account's program header before its body disconnected. The other reads failed offline. On ab362b87 the client kept the original workout open, even though the server had identified another owner. This reproduces a client isolation failure in simulation. No observation involved real users.

The client now checks the owner on interrupted reads and verifies the feed against any supplied header on complete reads. Bootstrap and training feed GETs now send the same authenticated owner marker as program, favorites and logs. Private no-store and server timing are preserved. A complete consistent account switch still works. Older servers without a feed header remain compatible. A disconnect before any identity arrives cannot establish an account change.

Five of eight local cases failed on the parent with simulated responses, including the program path and injected feed headers. All three same-owner controls passed. All 45 local controller checks passed after the change on Node 24.24.0 with synthetic HTTP and storage. The eight new cases also passed with the private response helper. A changed owner cleared the view without writing or deleting the local queue. A fresh read as the original owner replayed the manual 96.375 kg set at RPE 6 once. The Chromium scenario breaks a simulated response stream with two sets in browser storage and checks both visibility and ownership.

Isolated LAB remains v190 (b21c4716). For device acceptance use two dedicated synthetic accounts on the same iPhone and Android browser, interrupt the response after headers and confirm logout of the workout view, then verify the original owner's pending sets and history after reconnect. Physical devices, real provider sessions and an approved matching deployment were unavailable.

## 31 December 2026 · Offline effort corrections when Web Locks access is refused

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/c591a10687cdea732cfe89c061e82ba39818b691) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/cf9944cfc5da34a8f4fea4e17232020a40d9ef37) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

A synthetic browser exposed Web Locks but threw SecurityError on property access, threw at request time or rejected the request. The parent failed to persist an edited draft, enqueue the correction and replay an existing queued correction in separate local reproductions. An editor holding a lock could also request automatic adjustment after a second context added a manual choice during draft review.

Use the existing lock-free path only when locks are absent or access is denied before entering the callback. A busy lock, an abort or an exception inside a write cannot trigger a second attempt. Since another tab may lack access independently, recheck the queue after draft review before closing or changing sets, verify the revision before replay, and refresh pending records after a batch. This adds local reads even for lock holders. Ordinary replay checks a single key. A calculation checks the queue for other reports and manual choices. Storage failures and server revision checks remain in force.

Local Node 24.24.0 checks passed (166 checks and a separate mixed-access regression). The controller harness used simulated storage and HTTP. With target 8 and 100 kg for eight reps, changing actual effort from 6 to 9 reduced the automatic next set from 105 to 97.5 kg on a 2.5 kg grid. A manual 96.375 kg stayed manual. Each correction took one server write despite a second refresh. In the mixed case the automatic update was suppressed, then the manual report synced once. The Chromium fixture injects lock rejection separately during editing and replay with real IndexedDB.

Isolated LAB remains v190 (b21c4716). A matching approved build and physical iPhone and Android with dedicated test accounts are needed to verify browser privacy settings, device-specific storage availability and actual network recovery. This fallback does not make unavailable storage durable. No external provider, merge or deployment.

## 31 December 2026 · Cancellation confirmation and draft retention

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/99a3d641eddfedf3fe2bee2ce9e0e5b69aa53b28) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Acceptance checklist](2026-12-06-final-launch-readiness.md)

On 79a96ed1, a simulated cancellation reply without an end timestamp removed the only local edit (98.125 kg over a manual 96.375 kg), hid the active workout and marked its ID closed. The next refresh rejected the still-active server workout twice and ended in an error state. This was an injected inconsistent response. There is no evidence of a live incident.

Check the cancellation against the confirmed start, baseline, chronological end, live workout shape and set counts before recording closure or clearing reviewed drafts. The immediate next revision must preserve the recorded sets, including RPE and manual weight. A later revision can contain intervening changes from another device. Apply these checks to a cancellation response, a conflict and a retried start. A start without a prior snapshot can verify the returned structure but cannot compare earlier reports.

31 of 42 new cases failed on the parent. All 42 passed after the fix, including cancel before any sets, valid cancellation after intervening changes, no duplicate writes and recovery on the next verified read. Local Node 24.24.0 controller and sync checks passed 168/168 with synthetic HTTP, storage and workout data. Run `node --test --test-name-pattern='cancellation receipt|checks cancellation' tests/smart-sync-16-controller.test.mjs` in the standalone app. See the draft for hosted CI and browser scope.

Isolated LAB v190 at 100% (b21c4716) remains unchanged. Physical iPhone and Android recovery, real network interruptions and provider sign-in require devices, dedicated test accounts and an approved matching build. No merge or deployment.

## 31 December 2026 · Retried starts after completion

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f9e7ce0ff04d777c11245327927efe29229cb512) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Acceptance checklist](2026-12-06-final-launch-readiness.md)

On df0c2fb5, capture a start retry, refresh after the session finishes elsewhere, then return a conflicting success for that request ID. The displayed actual RPE changed from 6 to 9 at target 8 without a revision change. Another reply silently replaced the manual 96.375 kg selection with an automatic one. With no visible prior workout, a response containing no completed sets could increase the totals. These were synthetic HTTP responses. No live incident or server-side data change was observed.

The start handler now checks a live finish even without an active workout. It shares the visible history with the current account snapshot, so an earlier callback checks the latest confirmed summary, sets and follow-up. A repeated revision must agree. A newer correction can update the set while preserving the original summary. Cancelled replies cannot supersede a visible completion. Without a retained snapshot, the client can check structure but cannot compare earlier values.

12 of 14 new cases failed on the parent. All 14 passed after the change, including an exact retry and a newer correction followed by a contradictory repeat. Local Node 24.24.0 controller and sync checks passed 193/193 with simulated transport and storage. Run `node --test --test-name-pattern='verified start retry|replaying a workout start' tests/smart-sync-16-controller.test.mjs` in the standalone app. See the draft for hosted checks.

Isolated LAB v190 (b21c4716) remains at 100%. Physical iPhone and Android recovery over real network interruptions and provider sign-in still need devices, dedicated test accounts and an approved matching build. No merge or deployment.

## 31 December 2026 · A second tab corrects a set before acknowledgement

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4ef2b6d84c4d0e07b5f8e16b6eba8109e25b9d3d) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Acceptance checklist](2026-12-06-final-launch-readiness.md)

On ba1c1f24, simulate two tabs without a shared lock. After the server accepts 96.375 kg at RPE 6, the second tab removes the acknowledged device entry and queues 93.125 kg at RPE 9 on the same set. The delayed acknowledgement in the first tab correctly leaves the new entry on disk, but the controller still shows the old revision. On reconnect, a conflicting replacement could also appear without a review warning. A history-only read could offer an obsolete revision even after both edits had been removed.

When the device reports that a different revision now occupies the key, the controller reads the account queue again. It shows the current edit, flags an incompatible base for review and leaves a valid correction for ordinary sync. A failed read signals a storage retry. An unchanged direct save and an unchanged history-only acknowledgement require no extra read. No new request is sent from the acknowledgement handler.

7 of 13 new cases failed on the parent. All 13 passed after the change. The tests cover direct saves, reconnects and history, including a correction sent exactly once, no duplicate write on conflict and recovery from an interrupted read. Local Node 24.24.0 controller and sync checks passed 206/206 using synthetic storage and HTTP. Run `node --test --test-name-pattern='queue replacement during acknowledgement' tests/smart-sync-16-controller.test.mjs` in the standalone app.

The two-tab timing is simulated. The hosted checks in the draft cover browser storage separately. Physical iPhone and Android recovery, real network changes and provider sign-in still require dedicated devices, test accounts and an approved matching build. Isolated LAB v190 (b21c4716) remains at 100%. No merge or deployment.

## 31 December 2026 · First offline effort target after interrupted device cleanup

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a299d9b5d3bbda0a065728ce6db21d4d9fedfe33) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Acceptance checklist](2026-12-06-final-launch-readiness.md)

On 75ca7a07, start a four-set independent workout with a 20 kg plan and no effort target. Log 100 kg × 8 on the first set, interrupt local cleanup after a successful save, then go offline. Record sets two and three at 100 kg × 8 and actual RPE 8 and 9. Set the first target to 8, lose the response to set two and reopen. All three performances synced, yet the fourth set stayed at 20 kg instead of updating to 97.5 kg. The same failure occurred with a 7.5 target override on set three and when the first target was entered on set three.

The earlier confirmed set was still on the device. It prevented the next two adjacent sets from retaining evidence needed to restore the requested adjustment. Use the existing verified sequence of newer writes to preserve that evidence. The first completed set keeps its blank target. An unexpected revision, different effort, skipped position or manual next weight still prevents an automatic change.

Four of 11 new cases failed on the parent. All passed after the change. The three recovery journeys produced three writes for three sets and an empty queue. Local Node 24.24.0 controller and sync checks passed 217/217 with simulated HTTP and storage. In the standalone app run `node --test --test-name-pattern='first offline target after interrupted cleanup|first target load after device cleanup' tests/smart-sync-16*.test.mjs`. See the draft for hosted tests using the repository training store.

Isolated LAB v190 (b21c4716) remains at 100%. The interrupted responses were simulated. Physical iPhone and Android recovery, provider sign-in and real network transitions still require dedicated test accounts, devices and an approved matching build. No merge or deployment.

## 31 December 2026 · Alternating exercises during recovery of the first target

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/3806dbbd3e9389c173d235fe8dd97d149dd38bb5) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Acceptance checklist](2026-12-06-final-launch-readiness.md)

On 20d65c37 the single-exercise case passed. In an independent session leave the first confirmed bench set on the device after local cleanup fails. Offline, set the first target to 8 on bench set two, log a goblet squat at its planned target, then record bench set three at 100 kg × 8 with target 7.5 and actual RPE 9. Lose the reply to either the second bench set or the squat and reopen. All four performances synced. The fourth bench set retained the 20 kg plan weight, while uninterrupted replay produced 97.5 kg.

The queue treated every alternating sequence as insufficient evidence for the next load when a previous confirmed row remained on the device. It now checks every pending set for corrections and undos, retaining the existing independent checks for the full sequence, the target history and the current workout revision. The adjustment still requires matching reports across exercises. Changed or missing evidence, a skipped position, a manual weight, pain or a second exercise's target change cannot authorize a new estimate on retry.

Three of 18 new cases failed on the parent. All passed after the change, including both lost replies, the manual 93.125 kg selection and the pain hold. Four reports produced four writes, with a separate write for the optional manual selection. Local Node 24.24.0 controller and sync checks passed 235/235 with synthetic HTTP, storage and workout data. Run `node --test --test-name-pattern='alternating exercises after interrupted cleanup|first target override after cleanup' tests/smart-sync-16*.test.mjs` in the standalone app.

Isolated LAB v190 (b21c4716) remains at 100%. The interruptions were simulated. See the draft for hosted checks. Physical iPhone and Android recovery, real network changes and provider sign-in still require dedicated devices, test accounts and an approved matching build. No merge or deployment.

## 31 December 2026 · Correcting two sets offline before switching exercises

[Fix 9b6461e5](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9b6461e5be4c736377f696ccf29daa832a94d7df) · [Parent f5e9fee5](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f5e9fee547fa88b5cda2304fdcf2074f8ee698b8) · [Candidate results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

With target RPE 8, log two bench sets of 100 kg × 8 at actual 7 and 6. The third set suggests 105 kg. Go offline, correct the first two ratings to 8 and 9, then log a goblet squat. Lose the reply after the server saves the first correction and reopen. Both scores synced but the third set still suggested 105 kg. Uninterrupted sync suggested 97.5 kg.

When the corrections entered the queue, the squat was not yet present. The adjacent bench records could only restore an adjustment at the end of the queue. They now retain local revision IDs with their existing snapshots. When the queue later includes another exercise, the same mixed exercise checks verify the committed results, workout version, remaining edits and acknowledged revisions. The server calculates the load. No extra fields go into the PATCH. Legacy adjacent records without this evidence stay conservative.

Two queue cases failed on the parent, with and without the first receipt remaining on the device. The simulated controller reproduced the stale increase. All 284 local tests passed after the fix on Node 24.24.0, including the sync and dictation suites and four controller cases using simulated HTTP and storage. Three offline edits produced three writes. The manual selection stayed at 96.375 kg. A pending pain score blocked automatic adjustment. Replaced entries, missing proof, changed results, gaps and revision jumps cannot authorize this calculation.

Run `node --test --test-name-pattern='offline RPE corrections before switching|replay after correcting effort then switching' tests/smart-sync-16*.test.mjs` from the standalone application with its dependencies installed. The hosted controller tests use the project test database. Physical iPhone and Android recovery remains open pending devices, dedicated test accounts and an approved matching build. Isolated LAB v190 (b21c4716) remained unchanged. No merge or deployment.

## 31 December 2026 | Re-saving a completed set before correcting RPE offline

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9982a43f41146ec65792fcb770702177b91a3eb3) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/5ed3f5d748e4deb207964e2193a0b0b99e321411) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

Re-save the first completed set unchanged while offline, then correct the second set from RPE 6 to 9 at 100 kg × 8 with target 8. On reconnect the first entry needed no write. The calculation still counted it as a pending write and left 105 kg on the third set. The simulated controller reproduced this on the parent with both a normal response and a lost reply.

The queue now recognizes a leading unchanged completed report at the same workout version when its original, requested and confirmed fields match. It must still be acknowledged before replay can adjust the next set. The correction takes one write, including after a lost response. The automatic suggestion becomes 97.5 kg and a manual 96.375 kg stays unchanged. Tests cover a repeated movement in another slot, duplicate entries, altered fields, missing version, wrong owner, pain, failed cleanup and a three-set trend.

Run `node --test --test-name-pattern='re-saving an unchanged|replay skips unchanged|only confirmed older sets' tests/smart-sync-16*.test.mjs` from the standalone application with its dependencies installed. On Node 24.24.0, four focused queue cases and two simulated controller cases failed on the parent. After the fix all 298 local checks passed across queue, set dictation and four controller scenarios with synthetic HTTP and storage. The full database-backed controller suite runs in CI.

Physical acceptance still requires an approved matching build, dedicated test accounts and physical iPhone and Android devices. Test both a normal reconnect and a disconnect after submission, then finish and check that history contains one workout with the corrected effort and original target. Isolated LAB remains v190 (b21c4716).

## 31 December 2026 · Re-saving a set after or between offline corrections

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/64bb713a6a2d29463c71bcc9ec6cadd393ffd2ce) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/58d50d13b812ccc4f68c4ec866415877a7a53ce5) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

Reverse the preceding test. Correct the second set from RPE 6 to 9 at target 8 while offline, then save the first completed set again without changes. On reconnect the unchanged entry still counted toward the length of the queue, leaving the automatic next weight at 105 kg. The same issue occurred with an unchanged report between two corrections, even if the first response was lost.

For a single workout at one revision with distinct keys, replay now acknowledges exact, pain-free repeats before sending edits. This keeps the original write order. Preview and retry evidence use the same order. Failed removal prevents automatic adjustment. A manual 96.375 kg stays selected. The synthetic automatic case now shows 97.5 kg after one correction, including when its response is lost. The interleaved case takes two writes in order.

Run `node --test --test-name-pattern='re-saving an unchanged|unchanged set between corrections|replay skips unchanged' tests/smart-sync-16*.test.mjs` in the standalone app with dependencies. Six queue cases and two simulated controller cases failed on the parent. After the fix, 315 local checks passed on Node 24.24.0 across queue, set dictation and four simulated controller cases. The controller used synthetic storage and HTTP locally. CI runs the project database tests.

Isolated LAB still serves v190 (b21c4716). On an approved matching build repeat both orders on physical iPhone and Android with test accounts, then complete and reopen history to verify a single workout. Devices and that build were unavailable here.

## 1 January 2027 · Offline RPE correction with an older workout in the queue

[Change and regression cases](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/3a4c5fc7728c2d68d5995251bb8ec21d148df261) on top of f8c355ed. The device still holds a set from a previous workout. Offline, correct a 100 kg set from RPE 6 to 9 at target 8 and save another completed set unchanged. The preview allowed a new estimate, but replay included the older workout when ordering acknowledgements and sent the correction with automatic adjustment disabled. The next set stayed at 105 kg.

Replay now orders the active workout's exact repeats within its existing queue positions. The older workout keeps its own history checks. In the synthetic example a single write updates the next set to 97.5 kg even when the response is lost. An incomplete history record stays queued for review. A manual 96.375 kg survives. Malformed or foreign records and failed removal of the repeated set still prevent automatic adjustment.

Three cases failed before the fix. Run `node --test --test-name-pattern='an interleaved history receipt' tests/smart-sync-16.test.mjs` for the seven new cases. All 336 checks in `node --test tests/{smart-sync-16,set-dictation}.test.mjs` passed locally on Node 24.24.0 with synthetic data. This exercises the queue and a simulated server.

Isolated LAB v190 (b21c4716) predates the fix. On an approved matching build, use dedicated test accounts on physical iPhone and Android to repeat the sequence after a disconnect, finish and reopen history, and verify one saved workout. No such devices or matching deployment were available here.

## 1 January 2027 · Stalled workout save after response headers

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4a2681a6dc8c491ce5d048863615791467b210b5) on a6464030, based on isolated LAB v190 (b21c4716).

A mobile JSON reader that ignored cancellation could leave the workout busy after the 15-second deadline. This blocked recovery even when the server already saved the set or completed the workout. The controller now stops waiting for the response body at the deadline. The write remains serialized until fetch settles, which can take longer if the transport ignores cancellation before returning headers.

Run `node --test --test-name-pattern='a stalled workout write response' tests/smart-sync-16-controller.test.mjs` in the standalone app. All five cases failed on the parent and passed after the change in a local Node 24.24.0 harness using the hook with simulated HTTP, storage and an in-memory workout fixture. The repository suite uses its database fixture in CI.

- A direct set, offline replay and delayed headers each retain the manual 96.375 kg at RPE 6. The next authenticated read retires the device record without a second write.
- A lost completion resolves from a single matching history entry. A stalled 403 stays a review issue and does not trigger automatic offline replay.
- The Chromium scenario in `scripts/smart-sync-browser.mjs` exercises IndexedDB and a synthetic server. It simulates an online event and delayed JSON delivery, then expects one PATCH followed by one GET.

Physical iPhone Safari and Android Chrome remain open. On a matching approved LAB build with test accounts, switch networks during save and finish, reopen history and compare set count, effort, load and manual selection. Neither those devices nor that deployment were available locally.

## 1 January 2027 · Offline RPE correction after interrupted cleanup and a repeated set

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/16b120e7e3eee3acd0d567df6de6a9d91a37ee2a) on a8c1091a, based on isolated LAB v190 (b21c4716).

With a target of 8, completing the third set at 100 kg × 8 and RPE 6 suggested 105 kg for set four. The server accepted a correction to set one but the device failed to remove its queue entry. While offline, changing the third RPE to 9 and saving set two unchanged left the suggestion at 105 kg after reconnect. The expected load in this fixture is 97.5 kg.

The queue now keeps earlier server-confirmed entries in place and clears unchanged reports in the current revision before replaying edits. It checks key uniqueness across the queue and preserves write order. A conflicting earlier entry or failed cleanup still blocks automatic adjustment.

Run `node --test --test-name-pattern='an unchanged set after an offline correction with an older receipt' tests/smart-sync-16-controller.test.mjs` in the standalone app.

- Three of five cases failed on the parent. All five and 180 queue tests passed locally after the change with Node 24.24.0, simulated storage, HTTP and in-memory workout data.
- The three successful recovery paths also passed extended finish and reopen checks. Reconnect and a lost reply each produced one correction and a 97.5 kg suggestion. A manual 96.375 kg remained manual. Each finished workout appeared once in history with actual RPE 9 on set three.
- The two controls cover a changed receipt and a second cleanup failure. Both retain the unresolved entry for review.

The repository controller suite uses a database fixture in CI. Device checks still require an approved build containing this change and physical iPhone and Android devices, which were unavailable here. Repeat with synthetic accounts, interrupt connectivity during save, and compare the reopened history and next load. No external provider was used.

## 1 January 2027 · Incomplete access recheck after offline recording

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/999cbb05fee770a3d81adfc0398d8f76d42b8272) on b7507377, based on isolated LAB v190 (b21c4716).

A synthetic trainee recorded 96.375 kg at RPE 6 with target 8 offline. A valid read paused access. The next HTTP 200 omitted access, canStart or plan items, used the string "false" for canStart, or returned malformed favorites. Each variant triggered a premature PATCH on both the single and split read paths. Two more cases accepted an incomplete new account snapshot. These are client recovery failures under injected responses. The server independently checks writes. No live incident or unauthorized write was established.

The controller clears a changed owner before validating the workspace. It now requires a boolean access decision and both item and favorites arrays before replay. A paused workout stays paused with its queue intact. A complete authorized read restores the pending set once with the manual load and actual effort preserved.

- Run `node --test --test-name-pattern='incomplete training read' tests/smart-sync-16-controller.test.mjs` in the standalone app. All 12 failed before the patch and passed locally afterwards alongside 180 queue tests and five stalled-response cases. Local Node 24.24.0 used an in-memory workout fixture and simulated HTTP and storage. The CI controller suite uses the database fixture.
- The mobile Chromium scenario in `scripts/smart-sync-browser.mjs` rechecks access with two sets in IndexedDB. Expect no PATCH, no editable set and both entries retained through the incomplete response. The next valid denial must still offer a recheck.
- Physical iPhone and Android recovery remains open. This workspace has no physical devices and the active LAB build predates the fix. Repeat on an approved matching build using a synthetic account. No external service or real user data is needed for these regressions.

## 1 January 2027 · Retaining a manual next-set edit after a failed draft lock

[Change and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a151cc1557671c9bef2431d5caea88abe2c523fb) on 25132fb7. Isolated LAB v190 (b21c4716, including #140) predates the candidate.

1. With a synthetic 100 kg set at target RPE 8 and actual 6, the fixture suggests 105 kg. Go offline and enter a manual 96.375 kg and RPE 7.5 for the next set.
2. Interrupt the shared lock request for the final edit. Another reproducible case returns a busy lock while a preceding device transaction is still pending and subsequently aborts.
3. Reconnect in the same page. Before the fix a refresh lost the draft or recovered 96 or 97 kg. Five of ten cases failed. The controller now waits for the preceding write before recording which stored revision the unsaved edit can replace. An intervening edit in another tab takes precedence.
4. The retained value is still marked unsaved. Confirm it explicitly. Expect one additional write, manual 96.375 kg and RPE 7.5, with no pending duplicate. A reload or a closed tab cannot restore a value that was never written to storage.

From the standalone app run `node --test --test-name-pattern='reconnect after a failed manual load lock' tests/smart-sync-16-controller.test.mjs`. Ten new cases, 28 related controller cases and 180 queue tests passed locally on Node 24.24.0 with synthetic HTTP, storage and in-memory workout fixtures. The local harness needed a dynamic queue lookup for five existing reconnect cases. The database-dependent load suite needs CI because the local scratch copy lacks the care store.

The Chromium journey in `scripts/smart-sync-browser.mjs` now injects an interrupted draft lock over stored RPE 7 and checks that 7.5 remains visible for review without an automatic write in both languages. Physical iPhone and Android recovery still needs devices and an approved matching LAB build. No external provider or real account was used.

## 1 January 2027 · Stalled browser lock before a workout operation

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/185292fc96b5049569c4916f12bbb53563319532) on e70ec45e. Isolated LAB v190 at b21c4716 includes #140 and predates this candidate.

An interrupted request for a Web Lock could leave the workout waiting indefinitely, before any storage or network timeout started. Simulated delays blocked a manual save, replay, discard, draft edit and finish. A late grant or denial must never start the abandoned action.

The lock helper now limits acquisition to 2.5 seconds, below the four-second draft snapshot timeout. The timer stops as soon as the callback runs. A started write retains the lock until its own operation settles. Pending sets stay in the device queue for a fresh read. A draft held only in memory still requires saving before closing the page.

- Run `node --test --test-name-pattern='delayed workout lock|started workout write' tests/smart-sync-16-controller.test.mjs` in the standalone app. All ten delayed-entry cases failed on the parent. They passed after the change, along with a control holding an active operation beyond six simulated seconds. Another 240 related tests passed locally on Node 24.24.0 with recorded fixture inputs, simulated HTTP and in-memory storage.
- The mobile Chromium journey in `scripts/smart-sync-browser.mjs` delays a 30 kg offline save. After timeout the late callback must leave IndexedDB empty. A manual retry at 31.25 kg must produce one queue entry. The existing reconnect journey checks that the two intentionally recorded sets synchronize exactly once.
- Physical iPhone and Android recovery remains open because matching devices and an approved LAB build containing the fix were unavailable. The delay is injected and does not establish a live incident or its frequency. No real account or external provider was used.

## 1 January 2027 · Partial workout response after reconnect

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a41ecfbb9050ff3b61e15d38751a14d0726cfd70) on b83dbe5b, based on isolated LAB v190 (b21c4716).

A synthetic set of 100 kg for 8 at RPE 6 against target 8 produced a suggestion of 105 kg. The trainee entered 96.375 kg and RPE 7.5 while offline. After a simulated device write failure, a successful response missing `feed.active` dropped the only copy of the edit. A complete retry could no longer recover it. The same loss occurred with false, zero or an empty string on both the combined and split reads. This is a fault injection result. There is no evidence here of a malformed response in live traffic.

The controller now requires an active session that passes validation or explicit null, matching the training store. A partial response stops reconciliation. After a complete read of the same workout, the unsaved edit remains flagged for review in the open page. An interrupted device write still cannot guarantee recovery after closing the page.

Before the fix, eight cases failed and the two null controls passed. Afterward all 261 local checks passed with a synthetic in-memory controller fixture and queue tests. The browser regression simulates an omitted field after a lock failure with RPE 7 stored and 7.5 pending. Check for 7.5 under review, 105 kg and no extra write after retry. See draft PR #158 for database, browser and build results. Physical iPhone and Android recovery remains open pending devices and an approved matching build.

## 1 January 2027 · Manual set correction during local cleanup

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/bd5858f1d8504b9959448316061d6bb7bc283483) on 93a61557, based on isolated LAB v190 (b21c4716).

A synthetic first set at 100 kg and RPE 6 against target 8 produced a 105 kg suggestion. Enter RPE 7 on the next set, revert it, then immediately choose 96.375 kg and RPE 7.5. If that device write aborted while the reverted draft was being removed, reconnect dropped the only copy of the correction. Three local cases reproduced the loss with early cleanup, late cleanup and rapid input.

Failed writes now share a reference to their last committed draft. When this page confirms removal of that revision, a refresh can recover the manual choice from memory over the empty store. A different stored revision still takes precedence. Closing the page before a successful save can still lose an unstored edit.

All 267 focused local checks passed using a synthetic in-memory controller and queue tests. Six new cases cover the three failures, a competing tab, failed cleanup and a successful replacement. Saving the recovered correction produced one additional server write and no queued duplicate. The browser test aborts a real IndexedDB transaction, refreshes the controller and checks the unsaved fields, explicit discard and return to 105 kg without a server write. See draft PR #158 for CI results. Physical iPhone and Android recovery remains open pending devices and an approved matching build.

## 1 January 2027 · Offline correction arriving after workout completion

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/b5b05ad2cc444784355e5b4a05209e6902034751) on b4e51ed2, based on isolated LAB v190 (b21c4716).

A tab read a completed workout before the other tab's offline correction reached the queue. A second synthetic response at the same revision changed the set to match the queued report. The controller removed the device copy despite the contradictory history. Six local cases reproduced this with actual RPE, manual weight, pain, target RPE, delayed queue visibility and a failed storage read. The tests inject contradictory replies and do not establish that the live server sent them.

The controller now checks a completed live workout against the same account's previously displayed revision before replay. A contradictory receipt is hidden and the correction stays pending for review. A consistent receipt or matching newer revision can clear the queue. An unrelated workout can still sync. The comparison needs an earlier valid receipt in this tab. The first read after a reload has no in-memory history baseline.

- 278 focused local tests passed using an in-memory controller fixture and queue tests. Eleven new scenarios include a partial history response, owner change, unrelated active workout and valid receipts. The partial response initially blocked refresh and now excludes only the affected workout.
- The Chromium regression injects an IndexedDB correction after reading the completed workout. Check that the conflicting revision cannot clear the device record, and that removing the synthetic fixture and reading the consistent row restores 82.125 kg without an extra server write. See draft #158 for build and CI results.
- Real iPhone and Android recovery remains open pending physical devices and an approved matching environment. No live accounts or deployments were used in this reproduction.

## 2 January 2027 · Retrying a history correction after a refresh

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/52eb287c0234c59dac94aa3b6fe29c0ed156fadf) on 5b18c510. Isolated LAB v190 (b21c4716) includes #140.

After a lost response, an editor can retain its original request while a refresh shows a later correction. A synthetic retry response containing the old weight under the newer revision replaced the displayed 105 kg with 102.375 kg. A conflicting next-day check-in could likewise replace an RPE, manual weight origin or recorded pain score. This was reproduced in client state by injecting contradictory responses. We did not observe corruption in a real database.

The controller compares correction and check-in replies with the current history or retained disputed row for that workout. Equal revisions must agree on the summary, follow-up and set reports. An identical retry can still confirm success. A valid newer revision can still include other corrections. If the record has aged out, the remembered version alone cannot verify the contents of an equal revision.

- Ten synthetic cases failed on the parent. The fix passed all 16 new cases and 294 focused tests in total on Node 24.24.0, using a local controller harness with simulated storage and HTTP responses. The cases include both a captured callback and an editor using the refreshed controller.
- The mobile browser fixture uses a disposable database. Lose a 104 kg correction response, correct to 106 kg on another simulated device, refresh, then inject 104 kg at that same revision on retry. The editor must retain 104 kg for review, history must keep 106 kg and the retry must add no revision. The script passed syntax checking. Playwright and the full database suite run in CI, linked on draft #158.
- Physical iPhone and Android recovery remains unverified without test devices and a matching approved LAB deployment. No real user data or external services were used in the scenario.

## 2 January 2027 · Changing between RPE and RIR during a workout

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/289c8009bb69f6aa03871ab24cdefff0758309b3) on d2f4197e, based on isolated LAB v190 (b21c4716).

A successful HTTP response to a scale switch could replace a manual 103.125 kg next set with 105 kg, change the reported RPE or even dismiss the active session. We reproduced this by injecting contradictory responses into the controller. No live incident or database corruption was observed.

The controller now accepts a switch only when the next active revision confirms the requested scale for the selected occurrence and retains the set reports. An inconsistent response leaves the last confirmed workout visible and asks for a refresh. The server may already have saved the switch.

- On the parent, both valid responses passed and all 22 contradictory cases failed. After the fix all 24 cases passed in both directions, including duplicate exercise occurrences, per-set targets, actual effort, pain, manual load provenance and unexpected closure. Local Node 24.24.0 verification passed 318 focused tests in total with simulated HTTP and storage.
- The mobile Chromium regression uses a disposable database and the exercise settings control at 320 × 680 in Hebrew and English. Log 100 kg × 8 with target 8 and actual 6, save 103.125 kg manually on the second set, switch to RIR and change only the returned weight to 105 kg. Check that the prior reports remain visible in controller state. Reload to confirm the saved scale without another write, then switch back to RPE and verify the reports. Both scripts passed syntax checks. See draft #158 for browser and build results.
- Physical iPhone and Android checks require dedicated devices and a matching approved LAB build. No external account or service was used for this scenario.

## 2 January 2027 · A stale tab can suppress an offline RPE correction's load update

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/11b73bed563df8c99d55f80ba4e20221ffd77429) on 5b206f2d, based on isolated LAB v190 (b21c4716).

Log 100 kg × 8 with target RPE 8 and actual 6. The automatic next weight is 105 kg. Open another tab, then correct the first report to RPE 9 offline. Before reconnecting, use the stale tab to reorder exercises, save a warm-up or start cardio. Each operation advanced the workout revision ahead of the queued correction. The correction then saved RPE 9 while leaving the old automatic 105 kg in the next row. The calculated value was 97.5 kg. This reproduction used ordinary synthetic writes with no corrupt responses.

The controller now checks device storage under the workout write lock for all exercise operations before changing the revision. The user can sync first, then retry the intended action. Existing version checks remain in force for independent devices, which do not share the queue. An explicit manual 103.125 kg must survive the same sequence.

- All six cases failed the write-order check on the parent. The local controller harness used simulated HTTP and storage with the application calculation and exercise functions. After the change, all 324 focused tests passed, including automatic and manual variants of all three actions.
- The mobile Chromium fixture uses a disposable database, shared IndexedDB and two pages at 320 × 680 in each language. Simulate an offline event, queue the correction through the controller, close that tab, click Move later in the other tab and sync through the review control. Check 97.5 kg before retrying the reorder and after reload, with one correction and one reorder. Both test scripts passed syntax checks. Browser, build and database results are linked on draft #158.
- Physical iPhone and Android recovery remains open pending devices and an approved matching LAB build. No live accounts, external provider or real connection loss were involved.

## 2 January 2027 · Two offline tabs, different RPE targets and an interrupted reconnect

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/30c4397500fc1910245519a2558baf31f6830ea1) on 19a82c7f, based on isolated LAB v190 (b21c4716).

Open a personal three-set workout with no target in two tabs. Offline, record 100 kg × 8 with target 8 and actual 6 in the first tab. In the stale tab record 96.375 kg × 8 with target 7.5 and actual 6. Lose the first reply after commit or interrupt the second request. On reload, the first report had established 8 as a shared target, but the second tab had prepared its edit without a record of the first. Only one set reached the server and the other remained pending for review.

The same IndexedDB transaction now checks the unique key, reads the owner's earlier entries and appends the edit. If the keys or revisions differ from the tab's snapshot, the controller rebuilds the replay evidence before insertion. Existing checks still require matching workout, revision and confirmed reports. This does not reconstruct missing evidence in old queued entries or coordinate independent devices.

- Four cases failed on the parent. All six passed after the change, including replacement of the earlier entry, manual third-set protection, uninterrupted sync and a genuine competing server edit. The latter remains a conflict. The local Node 24.24.0 suite passed 330 focused tests using simulated HTTP and storage.
- The mobile Chromium fixture uses two pages sharing IndexedDB and a disposable database at 320 × 680 in each language. Go offline, queue both sets, close the first page, drop the first committed reply, then reload. Expect exactly two writes, no pending copies, targets 8 / 7.5 / 8, the manual 96.375 kg and a 100 kg third-set suggestion at a 2.5 kg increment. Both test scripts passed syntax checks. CI links are on draft #158.
- No dedicated physical phones or matching approved LAB deployment were available. Device-level network interruption, background eviction and recovery remain unverified. Only synthetic accounts and reports were used.

## 2 January 2027 · Autosave in another tab during an offline RPE correction

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/7a8c3ef062680372505bf1899d2836a032d0fad1) on 536cda56, based on isolated LAB v190 (b21c4716).

- With a target of 8, recording 100 kg × 8 at RPE 6 suggested 105 kg. One tab queued a correction to RPE 9 offline. A second tab saved an unrelated set first. That advanced the workout version, so replay recorded the 9 but left the suggestion at 105 kg instead of 97.5 kg.
- Direct saves now check the shared queue for a pending next-load calculation on this workout version. The stale tab picks up the pending work before issuing a write. Autosave can resume after sync. A failed local write can be retried explicitly after sync. A manual next weight of 103.125 kg generates no calculation and remains unchanged. This check covers tabs sharing device storage. A separate device cannot read that queue.
- Three cases failed on the parent (different exercise, later set and direct fallback after a storage failure). The manual control passed. All 334 focused local Node tests passed with simulated HTTP and storage after the fix. Both updated test scripts passed syntax checks.
- The mobile Chromium regression uses two pages sharing IndexedDB and a disposable database at 320 × 680 in each language. Close the offline editor after queueing the correction. In the other page type 32.625 kg for goblet squat and blur. Expect no write before sync, then two writes total. Reload and verify the corrected 9, automatic 97.5 kg, manual 32.625 kg and one completed set. See draft #158 for CI results.
- Synthetic data only. No dedicated phones or matching approved deployment were available for physical iPhone or Android verification. Real network changes, background tab eviction and external providers remain unverified here.

## 2 January 2027 · Confirming changes to exercise order and set count

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f40b2d17598c4f73388d3c05be786d9c382e4434) on 23ca297f, isolated LAB v190 baseline b21c4716.

- Reproduced with synthetic, deliberately inconsistent successful PATCH responses. A structurally valid reply to adding or removing a set or moving an exercise could replace the confirmed workout even when it silently changed a manual weight source, actual RPE, target or pain score. A cancellation in the response could also clear the active view. No evidence that the deployed server generated such replies.
- The controller checks the next active revision against the expected order and reports computed with the store's occurrence and set-count rules. On disagreement it keeps the last confirmation and requests a refresh. A fresh read can recover a committed addition without another write.
- In the two-occurrence controller fixture 21 inconsistent cases failed on the parent and all three valid changes passed. All 24 passed after the fix, included in 358 passing local Node tests with simulated responses and storage. Both updated scripts passed syntax checks.
- Mobile Chromium at 320 × 680 in HE and EN uses a disposable database. Record RPE 6 with target 8 and choose 103.125 kg manually for set two. Add a set and alter only the response to label that load automatic. Expect a warning and unchanged view. Reload to see exactly one extra set with the manual choice intact. Remove the untouched set and verify the original reports. CI evidence is linked from draft #158.
- No physical iPhone or Android or matching approved deployment was available. Real network recovery and external providers remain unverified. Only synthetic data was used.

## 2 January 2027 · Cardio updates during a strength workout

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/39cf3223a83f0aff3be6236c67af5c955e2697e8) on b4411731, isolated LAB v190 baseline b21c4716.

- Reproduced with synthetic responses. A successful cardio PATCH could return the whole workout with a manual next-set load relabelled automatic, changed actual effort, missing pain or missing cardio results. The controller accepted the contradictory snapshot as confirmed. No live loss was observed.
- Reconstruct the expected activity using the shared cardio rules and the returned checkpoint time. Check the revision, action IDs, recorded payloads, exercise reports, metrics and their sources before updating the display. A repeat of the same confirmed action can return the unchanged version. On mismatch keep the prior workout and request a refresh. Do not retry the write automatically.
- Thirteen contradictory replies failed the new checks on the parent. Seven valid commands and one idempotent retry remained accepted. All 21 cases passed after the fix in a local controller harness with synthetic responses. Another 48 local controller checks and 180 sync tests passed. The full controller suite requires CI dependencies. Both changed test scripts passed syntax checks.
- Mobile Chromium fixture in HE and EN, 320 × 680, disposable database. Record target 8, actual 6 and 103.125 kg manually for set two. Finish walking and change only the returned strength load source. Verify the warning, reload to recover one finish and correct the walking effort to 7. The manual load and strength effort must remain intact. CI evidence is linked from [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158).
- Physical iPhone and Android recovery after actual connection loss and external providers remain open pending devices, dedicated test identities and a matching approved LAB build. No merge or deployment.

## 2 January 2027 · Exercise swaps with a manual next-set load elsewhere

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/a942d23e150cd7a1e45020e1f4a467e249d3a74f) on 77bbb934, isolated LAB v190 baseline b21c4716.

- Reproduced with simulated responses. A swap returned the workout with a different occurrence's 103.125 kg manual load marked automatic. The controller accepted it, as it did a changed RPE, a removed pain report or an unchanged exercise. No live loss was observed.
- Check the requested replacement, occurrence, version, original exercise and retained prescription before updating the display. Only the selected exercise can reset its load and warm-ups. A contradictory response keeps the last confirmed workout and requests a fresh read without sending the swap again. Existing server checks for access, restrictions and pain remain in force.
- The local controller harness accepted 19 contradictory replies on the parent. After the fix all 25 new cases passed, including valid coached, custom, restored import, repeated and legacy unit-changing replacements. In total 94 local controller checks and 180 sync tests passed. Both changed test scripts passed syntax checks. The complete app build and database fixtures run in CI.
- Mobile Chromium fixture in HE and EN, 320 × 680, disposable database. Record target 8, actual 6 and a manual next load of 103.125 kg for bench. Swap another exercise to bench. Change only the returned source of the original load. Check the warning, reload to see two distinct bench occurrences with blank loads on the replacement, then swap back. Expect exactly two writes and unchanged original results. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI evidence.
- Physical iPhone and Android recovery after real connection loss, provider sign-in and calendar integration remain open pending devices, dedicated test identities and a matching approved LAB deployment. No merge or deployment.

## 2 January 2027 · Preserve prescribed repetitions during RPE corrections

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/b4de083859e02706e3cd79033272d3b084375219) on 6302560b, isolated LAB v190 baseline b21c4716.

- Reproduced on synthetic data. A successful response for an RPE correction could change the next set from 6–8 to 10–12 reps and retire the queued report. A null range reached the dose formatter and caused a TypeError. This was an injected response, with no evidence of a live incident.
- Validate per-set ranges in the current exercise and in the original prescription against their respective set counts. Check both plans when confirming an edit, including another occurrence of the same exercise. A swap can change the active dose but must preserve the original prescription. A fresh matching read retires a queued correction without another write.
- On the parent, 14 of the 15 new local cases failed and the legitimate extra set passed. All 195 smart-sync-16 tests passed after the fix on Node 24. The controller and browser scripts passed syntax checks. The controller also tests a swapped exercise with a changed original range.
- The 390 × 844 Chromium fixture simulates two contradictory responses after the disposable store commits. Check the original prescription, reload, then verify one write per correction, target 8, actual 9 then 6 and the manual 103.125 kg next load. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI evidence.
- Physical iPhone and Android recovery after actual network loss, microphone use, external sign-in and Google Calendar remain open pending devices, dedicated test identities and a matching approved environment. No deployment.

## 2 January 2027 · Cardio and strength completion in the same workout

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/41a6ee0eafb38bf27c1d31fca8408d77f333a5ff) on 02ef2b0b, based on isolated LAB v190 (b21c4716).

- Reproduced locally on the parent with a synthetic walking prescription. Its placeholder set made the start dialog predict one set, while the finished session had zero strength sets and one completed activity. With three completed bench sets and a paused walk the dialog predicted four sets. The old finish check saw 3/3 sets and omitted the partial warning even though overall progress was 75%.
- Show separate counts before starting, on resume, in the workout and after saving. Warn about unfinished cardio even when all sets are done. Hide empty strength totals and set details for cardio-only sessions. Partial saves remain available. No changes to session records, access checks or the calculation of training volume.
- All 14 new Node 24 cases failed against the parent without the label helpers and passed locally after the change. [Initial CI](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/53302902948) caught three failures in a render harness missing the new progress dependency. Load the real module, retain the no-record state for empty retrospective entries, and cover completed and paused cardio in four more render cases. The Chromium script passed syntax validation. Its 390 × 844 test uses disposable storage, a completed ten-minute walk and a separate mixed workout with paused cardio. It checks both the pre-save dialog and a fresh dashboard read after saving via the test store. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI results by revision.
- This is synthetic coverage. Physical iPhone and Android runs, real network loss, microphone input, provider login, email delivery and Google Calendar still need dedicated devices, test identities and a matching approved environment. No deployment.

## 2 January 2027 · Opening a workout when the readiness response is incomplete

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9e4d04d1368192017eba1a9fe68006547bb71fb7) on 6239abc0, based on isolated LAB v190 (b21c4716).

- The [earlier mobile fixture](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/53303458717) supplied an empty object for the optional readiness panel. A valid fixture restored that test. On 6239abc0 the original lookup still threw on missing records, a null row or null readiness data. An incomplete report could also display undefined values. These are synthetic inputs. No incident with actual accounts was observed.
- Keep the dialog open when the signed-in account matches but the report cannot be verified. Offer a read retry in HE and EN, preserving the pain slider and withholding the report editor. An empty list still allows a new report. A missing viewer or conflicting owner triggers the existing account-change warning and blocks workout start. No change to stored permissions, training checks or the optional nature of readiness.
- Two of three local cases failed against the extracted parent lookup, and all three passed on Node 24 after the fix. The browser script passed syntax validation. Its 320 × 740 Chromium scenario checks recovery with five synthetic GET requests, no submissions, preserved pain input and blocked account mismatches in both languages. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI results by revision.
- A matching approved deployment, dedicated physical devices and test identities remain necessary for signed-in iPhone and Android acceptance, real disconnection, microphone, external sign-in, email and Google Calendar. No merge or deployment.

## 2 January 2027 · Confirming a readiness edit before starting a workout

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4836a03a51cc3efec8093a9cd67e715197f8f6a6) on dc6a6e80, based on isolated LAB v190 (b21c4716).

- The last change handled malformed initial reads. With a synthetic edit from energy 6 to 9, the parent save path still returned success for an empty list, the old report and a new revision with energy 6. The editor would close and discard the correction. No live incident was observed.
- In the pre-workout form, confirm the signed-in viewer, self scope, owner, day, report ID, next version and submitted values including cleared optional ratings. A lost response, server failure or inconsistent report triggers at most one fresh GET. Never resend a POST automatically. An inconclusive read leaves the draft in the open form, with workout start disabled until save or explicit cancellation. Denial or a changed account hides the draft and blocks start. No change to other wellness forms or the database.
- On Node 24, 20 of 22 added cases failed with the parent save logic isolated. All 25 readiness response cases passed after the fix. The mobile browser script passed syntax validation. Its 320 × 740 Chromium check simulates a dropped response, a stale report and an owner mismatch with intercepted wellness requests in HE and EN. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI by revision.
- This check covers response loss while the form remains open. It does not persist readiness drafts across page closure. Physical iPhone and Android recovery on real networks, microphone, external sign-in, email and Google Calendar still need dedicated hardware, identities and a matching approved environment. No merge or deployment.
