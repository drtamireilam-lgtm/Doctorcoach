# DoctorCoach 6.0 LAB verification log

## 2026-12-13 | RPE and equipment precision

Cloudflare readback matched 100% of isolated LAB traffic to Worker 187, version `5633415d-80fe-41dd-ad94-7a92d6cad0af`, deployed 2026-12-08 16:26 UTC. The successful build for that version records `e7ef497917016f37ea7702346b2f528b1cb8f178`, a descendant of [PR 140](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/140). A separate base branch points at this exact snapshot. No live changes.

Candidate code `2b966e453606aabc05b1606e496c6d58089f7d03`. On the previous code, four new regression cases failed. With five reps, target 8, actual 7 and 5 kg steps, a 20.124 kg load became 20.12 kg despite an upward estimate. A second kg rounding also moved pound increments off the selected grid. Continuous rounding could exceed the existing 5% bound. The candidate retains unavailable adjustments at the exact starting load, keeps converted increments and enforces the existing cap after rounding. Manual selection and explicit application remain separate.

### Local evidence on the candidate code

- Standalone test suite with Node 24.24.0, 2,721 passed, zero skipped. Focused subset 105 passed including updated RPE, manual override and reload. TypeScript no-emit passed.
- Isolated build with DC_ISOLATED_STAGING_BUILD=true and static target verification passed. Initial home JS 1,814,922 bytes raw and 473,634 gzip against limits 2,150,000 and 550,000.
- Built Worker HTTP smoke passed with disposable storage, synthetic sign-in, role separation, medical redaction, revocation, training history and synthetic Calendar retry, change and cancellation. No live account or external event.
- Chromium 158 local headless. Smart training component scenarios passed in Hebrew and English at 320, 390, 430, 768 and 1280 px. Smart Sync workout UI passed in both languages with actual browser IndexedDB and synthetic network, including two offline sets, reopening, lost response, duplicate protection, version conflict and logout.
- Browser commands use DC_CHROMIUM pointing to a working Chromium executable with scripts/smart-training-browser.mjs and scripts/smart-sync-browser.mjs (DC_SYNC_LANGUAGE=he and en). The system Chromium launcher lacked its binary. A temporary Chromium executable outside the project provided the browser. No project dependency changed.

### Open gates

Keep as draft. Check GitHub runs on the current PR head before repeating work. Remaining evidence includes the [release checklist](2026-12-06-final-launch-readiness.md), signed-in LAB testing, physical iPhone and Android with voice and manual fallback, real provider verification if approved, and physical performance comparison. Local tests and simulated viewports do not establish device acceptance. Next investigate the sign-in and navigation journey across backgrounding and reconnect, including retry and account switching. The [Hebrew controlled pilot proposal](doctorcoach-6-pilot-he.md) is pending owner review. No invitations, deployments or merges.

## 2026-12-13 | Foreground sign-in refresh and training CI

Read-only deployment check still points to LAB 187 at 100%, build e7ef497. The [previous Smart Training job](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/49046849127/job/150866231357) on e3e7152 failed before the pain workflow could open. [Public anatomy](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/49046849168), [isolated anatomy](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/49046849169) and [WebKit history](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/49046849171) passed on that earlier version.

- 1239419f6034235973d07d70e9a5d33d04a859fd reproduced the port 37888 failure locally and corrected all six training fixtures to use their actual loopback origin for both navigation and request filtering. With all six preferred ports deliberately held by unrelated local listeners, all six HE/EN Chromium scripts passed and no connection reached those listeners. Added tests for occupied ports and rejecting invalid addresses.
- 85ba7e1132cf873968df6e06a35642dcdd94aa18 fixes an expired synthetic workout login remaining visible on a foreground transition without focus. The pre-fix visibility check timed out, and a delayed successful bootstrap from before suspension was accepted after simulated expiry. Foreground and persisted page restores now request verification, coalesce simultaneous focus, defer during writes and invalidate pre-suspension reads that are still outstanding on return.
- Local Chromium 158, 390 × 844, HE and EN, scripts/smart-sync-browser.mjs with DC_SYNC_LANGUAGE=he or en. Synthetic visibility and page transition events, real React and IndexedDB, local SQLite and simulated server expiry. Confirmed signed-out state on 401, restored workout on fresh authorization, delayed stale read discarded, no extra writes, offline recovery and lost-response deduplication. No claim of physical background suspension or native browser cache restoration.
- Local code at 85ba7e1 passed all 2,723 standalone tests with no skips, TypeScript, isolated build and target checks, initial JS budget (1,815,551 raw and 473,789 gzip bytes), and built Worker HTTP smoke with disposable storage and simulated providers. No schema or deployment changes.

Next check the updated PR checks, including Smart Training. Verify backgrounding during a pending save, then voice interruption and manual fallback. Physical iPhone/Android, signed-in deployed LAB and live providers remain unverified. Keep the release on hold.

## 2026-12-13 | Dictated effort and fractional loads

- Rechecked LAB before selecting a base. Worker 187 still serves 100% at e7ef497917016f37ea7702346b2f528b1cb8f178. Continued from draft #150 at 09c9fc0. All four preceding checks passed (49050321701, 49050321633, 49050321629, 49050321631).
- Code 07c95d70e7f282d5053b12810caa9401ee699b3c. Reproduced Hebrew "אר אי אר 2" being recorded as RPE 2 instead of 8 and ".5 kg" being interpreted as 5 kg. Fixed the effort labels, half steps and fractional loads for set and program entry. Negative program weights require review. The program import test confirms RIR 2.5 maps once to target RPE 7.5. Four regression cases failed on the previous parser. All 23 focused tests passed after correction.
- HE and EN, local Chromium 158 at 390 × 844, scripts/smart-sync-browser.mjs with synthetic accounts, simulated microphone denial and recognition results, real IndexedDB and local SQLite. Confirmed keyboard fallback, RIR 2 → RPE 8, RIR 3.5 → 6.5, next recommendation above 80 kg, manual 80.5 kg, target 8 unchanged, three writes, one finish and reloaded history. Offline replay, lost responses and session expiry passed. The foreground check now waits for the 401 response before counting requests.
- Program editor passed both languages at 320 and 390 px, plus DC_PROGRAM_VOICE_ONLY=1 at 390 px for preview, confirmation, manual fallback and retry. Local tests passed 2,728/2,728, zero skipped. TypeScript, isolated build and target checks, initial JS budget (1,815,551 raw / 473,795 gzip bytes) and built Worker HTTP smoke passed with disposable storage and simulated providers.

Next check CI at the new draft head and continue the outstanding acceptance checks. Physical iPhone/Android suspension and microphone behavior, authenticated deployed LAB, live identity and Google Calendar remain unverified because only local fixtures and simulated providers were used. No merge or deployment. Release remains on hold.
