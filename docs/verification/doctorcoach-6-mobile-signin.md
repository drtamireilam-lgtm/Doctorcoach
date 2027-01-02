# DoctorCoach 6.0 | Mobile email sign-in

## 28 December 2026 | Switching languages after autofill

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f4a69a54756fcdee5ae314f198fbcebd1bce8352) · [Draft #158 checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52386995202)

Isolated LAB v190 (b21c4716, including #140) served 100%. Main was unchanged at 748e9ff6. All seven workflows passed on 59d73971.

### What changed

- In the synthetic sign-in page, delay the startup status response, populate the email field without an input or change event and follow the language link. On the previous candidate the translated page could restore a different session already signed in on the shared browser. A keyboard committing via compositionend alone also left the reload and language links unscoped. These are simulated events. No real account data was involved.
- Before following the language link the page now checks the visible field synchronously. An entered address selects this tab's fresh sign-in flow without copying the address to the URL or storage. The existing destination is retained. An untouched form and a code already in progress retain their own behavior.
- Keyboard composition, input and change events share the address check. Re-entering the same address with different capitalization preserves the option to use an existing code after a resend limit. Changing to another address cancels an outstanding code lookup.

### Verification

Eight targeted cases failed on the parent in HE and EN. All 316 local account UI tests passed after the change. The Chromium fixture assigns the DOM value directly at 320 × 568, clicks the language link, checks the destination and permits only provider discovery on the new page. The local browser launcher lacked its executable, so use the draft CI browser results for that check.

No deployment. Physical Safari and Android Chrome, real password manager event sequences and dedicated provider sign-ins were unavailable. On an approved matching LAB build, use two synthetic accounts and check language switching and reloading during delayed startup, then confirm code entry, manual recovery and the original return destination. Silent autofill without any event followed directly by a browser reload is outside the click check.

## 29 December 2026 | Direct browser reload after silent autofill

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9852c0b93ec9c0de2899fe1a25488dc032bc1f7d) · [Draft #158 checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52397164593)

Cloudflare reported isolated LAB v190 (b21c4716, including #140) at 100%. Main was unchanged at 748e9ff6. All seven workflows passed on 397da46e.

- Reproduction in HE and EN. Set the visible email field without input, change or composition events and reload directly without tapping the language link. On the parent, startup could read a session or pending code belonging to a different address in the same browser.
- On pagehide the tab can record a one-use flag for an empty visible form. No email, code or session identifier is added. A browser-reported reload without this flag starts fresh when there is no explicit recovery, account panel, linking or provider flow. This also covers a missed pagehide or blocked tab storage. In either case an untouched form may require fresh entry. Ordinary navigation continues to work as before.
- Six initial synthetic checks failed on the parent. The first local account UI run after the fix passed 328 checks. After extending the blocked-storage, missed-event and account panel cases, all 30 focused checks passed. The browser regression compares an untouched reload with a second reload after directly setting the DOM value at 320 × 568. See the draft CI for Chromium results. There was no local Chromium binary.
- The guard depends on navigation timing reporting a reload. Physical iPhone and Android password managers, browser process restoration, real provider accounts and signed-in testing of a matching LAB build remain unverified. No deployment.

## 29 December 2026 | Returning to email sign-in with Back or Forward

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/ab25befe5b6f8464f57b6a1160e00365df609845) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52462995713)

- Cloudflare reported isolated LAB v190 at 100% (b21c4716). On its source and on [89a4a20c](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/89a4a20cd22dfc9cc313567e6925b4270ad0f3ce), four synthetic HE/EN cases failed. Silently fill the email field, leave the page, then reconstruct it through browser history. The startup read could redirect into another active account on the same browser or show a different pending code form. A blank form visited in between could leave a reload flag belonging to that later page. No real accounts were used.
- On a new document reporting `back_forward`, ordinary email sign-in now starts fresh. This also applies to an untouched form, which can require re-entry. Direct reload keeps its empty-form behavior. The destination and language survive, and explicit code recovery, account panel, linking and provider paths keep their existing checks.
- All 336 local account UI tests passed. The six focused checks also passed after replacing the simulated empty flag with a second sign-in page. The Chromium fixture now visits two forms at 320 × 568, goes Back and checks the route and requests in both languages.
- The fixture uses synthetic responses. A restored in-memory page that does not restart the script, browsers missing navigation timing, password managers on physical iPhone and Android, and external providers remain unverified. Local Chromium was unavailable. See CI for browser results. No deployment.

## 29 December 2026 | Resuming the same sign-in document from memory

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/0c73673159ff914477d43219e11efdff3305945f) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52471153906)

The previous history fix on [9c0d6c0d](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9c0d6c0d18fbe38651d1ad47c4217b1a66ed457b) handled a new document. Returning to a cached document skips startup. In synthetic persisted page transitions, the prior UI retained typed addresses, code digits or account details and confirmation choices. Twelve HE/EN cases failed on the parent. Four more caught late replies from a simulated send or link inspection during development. No live incident was observed.

- Before caching, clear sensitive form values, registration and linking data, and cancel replaceable lookups. Returning starts fresh unless the displayed challenge still matches this tab's marker. In that case the server must confirm it before showing an empty code field. A pending action that cannot be cancelled requires fresh entry in a replacement document. The page never repeats the action.
- All 352 account UI tests passed locally. After refining late response handling, all 46 focused cases passed. The browser test dispatches synthetic persisted page transitions at 320 × 568 in HE and EN. It checks that a typed code and email are removed and returning sends no new sign-in action.
- Device acceptance remains open. On physical Safari and Android Chrome, use test accounts only. Confirm the browser actually retained the page, switch away from a partially entered code or checked registration form and return after a session change. Verify no previous details, digits or consent appear. Separately test an unchanged request, requiring re-entry of the code. A full reload or a simulated event does not establish native cache behavior. Physical devices, real password managers and external test providers were unavailable. LAB v190 remained separate from this draft.

## 29 December 2026 | Back and Forward between two sign-in forms

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/76ce27586af940c49e8b9257581c63f19ade02e8) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks) · [Previous checks](https://github.com/drtamireilam-lgtm/Doctorcoach/actions/runs/52480009504)

- On [8401997d](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/8401997dc512c3893d0af7852e53d3facebd0588), returning to an older cached form removed the newer form's recovery marker. Forward then lost the option to enter the newer code. The marker was lost in six simulated cases across HE and EN, covering an empty form, an older code and an unfinished send. This affected local recovery. It did not establish that the server cancelled the challenge.
- The older form stays on email entry and leaves the newer marker in tab storage. The non-identifying entry flag also keeps reload and language links on that form from using the newer request. Forward can recheck the matching request without sending another code. Explicitly requesting a new code replaces the marker on confirmation and clears the entry flag.
- A hosted JavaScript simulation ran the sign-in script with mocked DOM, storage, navigation and synthetic responses. All six recovery cases, 16 prior cached-page cases and two new language-change cases passed. The browser fixture simulates persisted events and a later marker before following the actual language link. CI runs the full Node suite and the Chromium fixture.
- Actual cache retention and password managers on physical iPhone and Android, signed-in acceptance of the matching build, and external providers remain open. No devices or provider accounts were available. Isolated LAB still served v190 (b21c4716). No deployment.

## 29 December 2026 | Back and Forward after the browser rebuilds the form

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/80da3a533531fb8832b0e477cbc24f8bab96ca7a) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

- On 7ac2899f, silently fill the email field on the Program sign-in page. Open a second sign-in for Care in the same tab, request a code, then go Back. When the browser rebuilt the earlier page instead of restoring it from memory, it erased the newer request marker in both HE and EN. Forward could no longer look up that code.
- A reconstructed ordinary form now leaves the tab marker intact and isolates email entry across language changes. Forward can recheck the later request once without resending. Direct reload keeps its previous behavior. This case covers an earlier form without an active code.
- Both new tests failed before the patch. All 26 selected sign-in history and recovery tests passed after it in a hosted JavaScript simulation with mocked DOM, storage, navigation and synthetic responses. The Chromium fixture now navigates Back and Forward with a local synthetic code request. See the draft for the CI result.
- Isolated LAB still served v190 (b21c4716). No deployment. Physical iPhone and Android autofill and history behavior, authenticated acceptance on the matching build and external providers remain open because the devices, approved build and dedicated test accounts were unavailable.

## 29 December 2026 | Distinguishing two requests in the same tab

[Code and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4c4ddba44dc29f0174bca220285fcd7b5e3487bd) · [Draft checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

- On b0c3a73f, edit an email or request a code on Program, then request another code on Care in the same tab. When Back rebuilt the older page with fresh=1 it queried the newer pending request under the earlier destination. This also happened when the browser lost the first history state. Six synthetic cases reproduced the lookup across Hebrew and English. No account access or successful verification was demonstrated.
- Each confirmed request gets a local random tag shared by its language variants. The browser history state contains only this tag. Email, code, challenge context and server marker stay out of history state and URLs. A reconstructed entry without a matching tag stays on email entry, preserving the later code for Forward. When storage or tagging is unavailable, the current page can still accept a code but history recovery may require manual entry.
- All 40 selected cases passed in a hosted JavaScript simulation with mocked navigation, storage, DOM and responses, including the two same-request translation cases. The Chromium fixture now requests two synthetic codes on separate history entries and checks that only Forward looks up the newer request. See the draft for CI evidence.
- Isolated LAB v190 (b21c4716) remains the baseline. No deployment. Physical iPhone and Android history handling, password managers, external providers and signed-in testing of the matching build remain open. No devices, dedicated provider accounts or matching approved deployment were available.

## 30 December 2026 | Back between two registration panels

[Fix and tests](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4c1e08fc8aac6cb4bb63788b316013a5e72a520f) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

With two synthetic registration panels in the same tab, a rebuilt older panel requested the newer account's status on Back. On 2af049a7 it showed the later address or followed the older destination when the synthetic response said the later account was linked. A page restored from memory instead removed the marker needed for Forward. This simulation did not demonstrate unauthorized access to account data or perform registration.

Registration panels now use separate random history tags just like email requests. Different sessions and missing history state return to email entry without a status lookup. A matching panel still needs its own server check. Leaving a restored document preserves the later panel for Forward. Translations of the same panel share the tag. Email, server identifiers and registration context stay out of URLs and history state.

Eight new Node UI simulations failed on the parent. Both same-session translation controls passed. All 380 account UI tests passed after the fix with synthetic storage, navigation and responses. The local Chromium launcher lacked its executable. The CI Chromium fixture now navigates Back and Forward between synthetic panels in both languages and checks the requests, displayed address, destination and unchecked consent. See the draft for results.

LAB v190 (b21c4716) remains unchanged. On physical iPhone and Android repeat Back and Forward both with an in-memory page and after browser eviction. Devices, an approved matching deployment and dedicated provider accounts were unavailable. No provider sign-in or live messages.

## 30 December 2026 · Back and reload with limited navigation timing

On [7340f5d9](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/7340f5d9646678c2f3322cba0e1d3c3343f785d8), an older registration panel requested the later account’s status when only numeric Back timing was available. With an empty timing list, reloading a silently filled email form requested the shared session. A throwing timing API stopped sign-in initialization. These are synthetic browser conditions. No real account data was accessed.

[477dc2d7](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/477dc2d74c0745288dca4241931b71a72cacfb14) uses numeric navigation timing when a modern entry is unavailable. A failed read with no usable fallback takes the guarded history path. Modern timing still takes precedence, and a confirmed blank form keeps its ordinary reload behavior. A browser exposing neither API without throwing still cannot distinguish reload or traversal from a new visit through timing alone.

In a V8 simulation of the generated page with synthetic browser objects and responses, 8 of 32 HE/EN cases failed on the parent and all 32 passed after the change. The Chromium fixture now also hides modern navigation entries during real Back and Forward transitions between two fictional panels. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI results. Device eviction, native autofill and external sign-in still need physical devices, dedicated test accounts and an approved matching build. Isolated LAB remained at v190.

## 30 December 2026 · Rebuilt sign-in forms with both timing APIs absent

On [baf6c2b5](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/baf6c2b51868509376d2e118e267e5bf530be585), opening a second sign-in in the same tab, requesting an email code there and going Back could cause an earlier form to check the later code request. This occurred for silent autofill, an edited email and a previous code when the browser retained history state but silently omitted both navigation timing APIs. A previous registration panel could similarly check the later panel’s account. The reproduction used fictional responses only and did not verify a code or demonstrate account access.

[c25b62ca](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/c25b62cac1da8b055e77bb2bc4e533c3b282fd3d) marks a plain sign-in entry with a local boolean before any input. The existing per-request and per-panel tags take over once available. In the absence of timing, a seen entry follows the same checks as Back and Forward. A new visit can still discover the session. A recognized reload retains the existing empty-form rules. If the browser supplies neither history state nor timing, a reconstructed entry remains indistinguishable from a new visit.

Eight of 56 HE/EN V8 simulations failed on the parent. All 56 passed after the change with synthetic DOM, history, storage and HTTP responses. The Chromium fixture now also exercises actual Back and Forward with both timing sources hidden, and checks that only Forward reads the later code or account. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI. Native autofill, OS eviction and provider authentication require physical devices, dedicated test accounts and an approved matching build. Isolated LAB remained at v190.

## 30 December 2026 · Email sign-in when the browser refuses history writes

On [ccb863bf](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/ccb863bff782849b7dce97c31eb696329d66a910), a simulated SecurityError from history.replaceState stopped a code request before send. A refusal after successful verification could leave an empty code screen without signaling the session change or navigating to the requested program.

[7db4843b](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/7db4843b6a2e3063ab3795e96596bd10eb20275a) keeps three boolean flags in the current document if updating the sign-in URL fails. The language link still reflects the current form. Subsequent transitions check the actual URL and retry if needed. A delayed session lookup cannot take over an edited and cleared form. This fallback does not persist across document reconstruction. OAuth callback and legacy proof cleanup are unchanged.

All eight new HE/EN tests failed on the parent and passed after the fix. All 404 local account UI tests passed. The new cases cover refusal during send, refusal during verification, a transient failure and a delayed response for a different account. They check a single send and verify, the original challenge, marker cleanup, session notification and return to the program. Run `node --test --test-name-pattern='mobile email sign-in' tests/standalone-account-ui.test.mjs` from the standalone app.

These are V8 simulations with fictional data, DOM, storage, history and HTTP fixtures. See [draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for CI. Native history restrictions and recovery after OS eviction still need physical iPhone and Android devices and a matching build. Real email delivery and external provider sign-in require dedicated test accounts. Isolated LAB remained at v190.

## 31 December 2026 · Email code entry with a restricted performance clock

[Fix 0c5fbf3d](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/0c5fbf3d2bc09dd29b44cc352d75841cda48db3a) on [cef877c6](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/cef877c6d97391b30122f9e99db8e4be98f7c158) · [Hosted results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

In the simulated sign-in page, a missing or throwing performance.now stopped startup while controls were being updated. A non-finite value broke the resend countdown. Denying access after a code was already pending also broke the timer. These failures occurred with fictional accounts and injected timing restrictions.

The resend timer now adds elapsed intervals. It uses monotonic samples when possible and a nonnegative wall-clock interval when either sample is missing or invalid. This avoids comparing timestamps from different clocks and counting a pause twice on recovery. Changes to device time can still affect the displayed wait during fallback. Server enforcement is unchanged.

All eight new HE/EN cases failed on the parent. All 412 local account UI tests passed on Node 24.24.0. With a 12.5 second server delay, the button stayed disabled at 12,499 ms, one resend used the pending challenge, and one verification used the replacement challenge and returned to the program. Run `node --test --test-name-pattern='mobile email resend clock' tests/standalone-account-ui.test.mjs` from the standalone app.

These tests execute the generated script with simulated DOM, clocks and HTTP. No physical iPhone or Android, restricted native webview, real email delivery or external sign-in provider was available. Check with dedicated accounts on an approved matching build. Isolated LAB remained at v190.

## 31 December 2026 · Back and Forward with a sign-in URL fragment

[Fix 4fc320c5](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4fc320c5376b1de3839ecd5f8b256fdfd00a353a) on [9361028c](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/9361028c3f569deeb9e34959768d88a0be28c822) · [Hosted results](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

Removing #email-form or #code-form cleared the stored history state before the page could identify its entry. Without navigation timing, a reconstructed form could read a different synthetic session and redirect to the program. Back also queried a later email challenge. With navigation timing, Forward could lose its own code form. Refused history writes stopped initialization outright. This was reproduced in a script fixture, with no evidence of a live incident.

Fragment cleanup now retains the existing entry state and allows ordinary anchors to remain if the browser blocks cleanup. A legacy linking proof still has to be removed before requests start. If that removal is refused, the page still stops. The OAuth callback is unchanged.

Eight HE/EN regressions failed on the parent. Two proof checks passed on both versions. All 422 account UI tests passed locally on Node 24.24.0. Back did not read the shared session or newer code. Forward resumed its own pending challenge with an empty code field. A manual sign-in made one send and one verification before returning to the program. Run `node --test --test-name-pattern='mobile sign-in fragment' tests/standalone-account-ui.test.mjs` from the standalone app.

The tests simulate history, storage, navigation timing and HTTP with fictional accounts. Real fragment traversal after OS eviction still needs physical iPhone and Android devices, a matching approved LAB build and dedicated test accounts. No email was sent or provider contacted. Isolated LAB remained at v190.

## 31 December 2026 · Late responses during mobile sign-in

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e3a8645e6cf7aa9cea06ea842969cd8be28e3c05) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/c8eb48acbc8a775c5ed22f0c7f66a6e9c6281152) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

A synthetic request that ignored abort kept the restored code or account panel locked after its 20-second deadline. Startup and provider discovery could also keep waiting without showing retry. All eight HE/EN cases failed on the parent. The sign-in page now ends its wait for status, pending-code and provider reads on cancellation, including when a response body is still pending. The existing 15-second provider and 20-second startup and recovery deadlines are unchanged.

All 431 tests passed locally with Node 24.24.0 using `node --test tests/standalone-account-ui.test.mjs`. Manual retries retained the original request or panel marker. A late reply could neither redirect the page nor replace a newer challenge or provider result. Only explicit submission verified the code. A separate control kept a pending send locked until settlement, with no second send.

The tests simulate clocks, browser storage, HTTP and fictional accounts. This reproduces a failure mode without establishing its frequency on devices. LAB remained v190 (b21c4716). A matching approved build, dedicated accounts and physical iPhone and Android devices are still needed to check network changes during sign-in, email delivery and real provider callbacks. No deployment or live sign-in.

## 31 December 2026 · Rebuilt sign-in without history markers or navigation timing

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/bde99b654caf6c62063cff765cc049b348fa1436) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/5ac4751fd2fdace24da6007c8bbb183fc38407ce) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

With neither navigation timing API available, a reconstructed sign-in document treated a failed history marker as a new visit. The synthetic session belonged to a different address than the previous autofill. The page queried it and redirected to the program. The six reproductions covered a refused history read, a refused write and a write that had no effect in HE and EN. This is a simulated failure, with no evidence of a live incident.

The page now checks whether a new marker was actually saved. If history cannot mark the form and timing cannot identify the visit, the page asks for explicit sign-in. This also applies to a genuine first visit under those restrictions. Recognized new navigations still discover the session. If the browser silently ignores URL changes, the current document retains the intended language and recovery flags. No new persistent storage is used. A browser losing a previously saved marker but accepting a new one without timing is still indistinguishable from normal startup.

Six known-navigation controls passed on the parent. All 443 account UI tests passed after the change on Node 24.24.0. The fallback queried only provider availability, preserved the later request until manual submission and returned to the program after one synthetic send and one verification. Run `node --test --test-name-pattern='unidentified mobile history entry' tests/standalone-account-ui.test.mjs` in the standalone app.

The Chromium fixture uses Back with both timing sources hidden and injected history write refusal. See [CI](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) for browser results. Local Chromium lacked its executable. Physical iPhone and Android recovery after OS eviction, email delivery and external authentication still need devices, dedicated test accounts and an approved matching build. Isolated LAB remains v190 (b21c4716). No merge or deployment.

## 31 December 2026 | Back during sign-in storage cleanup

[Code and regression cases](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/b6bb4c0389b0c7d9d394bbe26e6d3a1b9e3369fc) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158) · [Acceptance checklist](2026-12-06-final-launch-readiness.md)

On c1b34ce0 the response could arrive while the page was visible but IndexedDB could finish releasing the login lease after restoring the page from cache. In both languages the old verification removed the newer page's email recovery marker. A provider start or account switch instead issued a second navigation after the fresh sign-in redirect. All six simulated Back cases failed. Six ordinary sign-ins and account changes passed.

Finish the confirmed verification's tab cleanup and session notification before waiting for lease release. Keep the existing retirement check before opening the account and guard both other redirects after the wait. The original transaction still finishes. No cookie write is repeated.

All 455 account UI tests passed locally on Node 24.24.0. To isolate the 12 cases run `node --test --test-name-pattern='mobile sign-in during delayed lease release' tests/standalone-account-ui.test.mjs` from the standalone directory. The harness delays the completion callback and simulates persisted pagehide and pageshow events, a newer opaque marker, storage and server responses. It verifies one navigation, the expected session signal, marker state and no extra network calls.

The local Chromium executable was unavailable. Hosted browser coverage is recorded in the draft and does not establish physical cache eligibility. On an approved matching build, check Back after switching to a second sign-in entry on iPhone and Android with dedicated test accounts. Confirm the newer code is still available on Forward and no unsolicited provider redirect occurs. Devices and external provider accounts were unavailable. Isolated LAB stays on v190 (b21c4716). No merge or deployment.

## 31 December 2026 · Back during a pending email code check

On [84727a30](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/84727a30766f7a9208999bf67604064011bfb7af), a slow response body during reload or a second trip through Back and Forward caused the sign-in page to redirect to a blank email form. The page treated a scoped read like an unfinished cookie write. A valid code could no longer be entered from that page.

[45cc4dc6](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/45cc4dc6835775541b26e61b68469b69b620a8e5) cancels the scoped pending read when the page enters the back-forward cache. On return it rechecks the same opaque marker only if the tab still owns it. A replaced or cleared marker opens a blank form without reading the other request. Late results cannot reset the next form. The existing handling of cookie writes remains unchanged.

All 12 new regression cases failed on the previous tip. All 467 sign-in UI tests passed locally on Node 24.24.0 after the fix. Run `node --test tests/standalone-account-ui.test.mjs` in the standalone directory. The cases simulate persisted page transitions in Hebrew and English with synthetic email, code, storage and server responses, including an expired result delivered late. They check for no replay, empty digits and verification against the rechecked challenge only after explicit submission.

Isolated LAB remains v190 (b21c4716). On an approved matching build, use dedicated test accounts to revisit the page while the code check is pending and verify the same behavior on iPhone and Android. Physical browser cache behavior and email delivery remain unverified because no devices or external test accounts were available. No merge or deployment.

## 31 December 2026 · Back after an offline email code check

[Previous candidate](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/75279b56703112139172f3b18649727211c4e794) · [Fix](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/e69ad3162e20adfca994e0158a4fc53204778dcb) · [Checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

If the pending code check had already failed offline, returning from another page discarded the retry and restart buttons. The previous fix handled navigation during a read. After a failure, the screen now keeps both choices and localized feedback for the same request without making another call. Retry requires an explicit tap. Returning to email entry clears the old request only when it is still current.

An earlier form could also read or discard a newer marker on retry. The page checks ownership before retry and when the reply or error arrives. A replaced marker stays available to the newer form. The older page opens a blank email form without a send, verification or shared session lookup.

Run `node --test tests/standalone-account-ui.test.mjs` from the standalone directory. Eight of the first 12 HE/EN cases failed on 75279b56. Four controls for removed or replaced markers passed. Six additional cases with a replacement during retry failed before the response guard. All 485 account UI tests passed after both changes on Node 24.24.0.

These tests simulate network failures, persisted page transitions and tab storage with synthetic data. On an approved matching build, interrupt recovery after receiving a test code, wait for the failure, leave and return, then reconnect. Confirm that retry recovers the same request with empty digits and that restart returns to email entry. Physical Safari on iPhone, Chrome on Android and actual email delivery remain open because devices and dedicated provider accounts were unavailable. Isolated LAB remains v190 (b21c4716). No merge or deployment.

## 31 December 2026 | Forward to a later code after Back to an expired panel

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/d2340def1b5ba6cc031c6c9f5a9f724428b2e898) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/4c0b0f256bf02bba2bb5ce379f93f17311061ffc) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

A reconstructed account panel could erase a later email request in the same tab. After the old session expired, Back and then Forward lost the code form even though the later request was still pending. The old panel now clears its own state and keeps email entry separate, including through a language change. Only Forward to the matching form checks that request. The code field starts blank.

On 4c0b0f25 eight HE/EN cases failed, covering expiry, replacement, a failed check followed by a local restart, and expiry on retry. Both valid-panel controls passed. All 495 account UI tests passed after the fix with Node 24.24.0 and simulated navigation. The Chromium fixture adds real Back and Forward transitions with synthetic HTTP responses and both normal and unavailable navigation timing.

For physical acceptance, use two synthetic visits in the same tab on an approved matching build. Let the first registration session expire, request a code on the second visit, return to the first panel, choose email entry, and move forward. Verify that only the second visit resumes its own challenge without a resend, verification, or redirect. Repeat in both languages. Physical Safari on iPhone, Chrome on Android and actual mail delivery remain open pending devices and dedicated test accounts. Isolated LAB remains v190 (b21c4716).

## 31 December 2026 | Back to a provider error retained in history

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/0705e1da1b878758ed5288ad40112559e8621179) · [Parent](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f6f9beac913a73e8286efb3eb291f6f4ff2f9683) · [Candidate checks](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158/checks)

If the browser rejected a history update, a canceled or failed sign-in could leave oauth_error on an older URL. After requesting an email code on a later visit in the same tab, Back to the old URL could look up the later request and present its code form. A missing-state callback could instead consume the later English preference and redirect the Hebrew page. No code was submitted automatically.

A reconstructed provider error now requires a matching history tag to resume an email request. Otherwise the older page offers email entry, keeps the notice in the current language and leaves the later request and language preference alone. Forward can recover the matching challenge with an empty code field. Ordinary provider returns retain the existing recovery path.

All 18 new HE/EN simulations failed on the parent. After the fix, node --test tests/standalone-account-ui.test.mjs passed all 513 tests on Node 24.24.0, including modern, legacy and unavailable navigation timing. The Chromium fixture in scripts/oauth-browser-smoke.mjs adds real Back and Forward actions with blocked history writes, unavailable timing and synthetic HTTP responses. The local Chromium launcher lacked its executable, so browser verification runs in CI.

Isolated LAB remains v190 (b21c4716). On an approved matching build repeat with dedicated test accounts in physical iPhone Safari and Android Chrome after canceling a provider flow. Verify no pending-code lookup on the unrelated page, the correct language and an empty code field on Forward. Devices, real email delivery and actual Google/Apple sessions remain unverified.

## 1 January 2027 | Recovering a stalled mobile registration

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/38dd0a32dec4da3cb82c1167ef6d59339e30fa90) · [Draft #158](https://github.com/drtamireilam-lgtm/Doctorcoach/pull/158)

Cloudflare reported isolated LAB v190 at 100% (b21c4716, including #140). Main was 748e9ff6. All seven workflows passed on [3b2aff21](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/3b2aff216b8317983a2445ccdf15bddca37378b5).

1. Confirm a synthetic registration. Hold the request or the successful response body beyond the 20-second deadline and ignore abort. On the parent the controls stayed locked, with no way to check the outcome. A late success could still redirect the page.
2. Registration sets no sign-in cookie. The deadline now ends the UI wait and opens the existing manual status check bound to the original registration context. It clears the displayed email and consent. The client never resends enrollment automatically. Cookie-changing actions retain their original serialization.
3. Recheck a completed, pending or replaced session. Only a confirmed match opens the program. A pending offer needs fresh consent. A changed session allows a return to sign-in. Releasing the stale success must cause no extra redirect, notification or write.

All 12 new Hebrew and English simulations failed on the parent. After the fix, `node --test tests/standalone-account-ui.test.mjs` passed 525/525 on Node 24.24.0, including the cookie lock guard. The Chromium fixture in `scripts/oauth-browser-smoke.mjs` holds a synthetic receipt across a session change at mobile width in both languages. Syntax checked locally. The local browser launcher lacked its executable, so browser execution is in CI.

Physical iPhone Safari and Android Chrome remain unverified. On a matching approved LAB build with dedicated accounts, interrupt the connection just after consent, recheck once and confirm a single enrollment and no redirect into a changed account. No real email, external login or production enrollment was used.

## 1 January 2027 | Stalled mobile sign-in responses after headers

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/8da48b7f851dc2ef365d882add111a1d33712a8e) against 04ee88d9, based on isolated LAB v190 (b21c4716).

A mobile browser can process the response headers while the JSON reader stalls and ignores cancellation. The page then kept its controls and the cross-tab cookie lock occupied. A delayed success could still redirect the user. Timed requests now stop waiting for the body at the original deadline. Cookie-changing requests still hold the lock until fetch settles, even if the transport ignores abort before headers. In that case the wait for headers can still exceed the deadline. Account connection inspection and handoff preparation issue no cookies and can also time out before headers.

For a lost verification receipt, check the original email request manually. If it is gone and the active account has changed, return to sign-in. A late success must cause no navigation, session signal or repeat write. A missing sign-out confirmation still requires a manual retry.

All 12 new Hebrew and English body stalls failed on the parent, as did the strengthened late-header check. All 537 account UI simulations passed locally with Node 24.24.0 via `node --test tests/standalone-account-ui.test.mjs`. They cover code send and verification, provider start, logout and both connection reads. The Chromium fixture in `scripts/oauth-browser-smoke.mjs` uses synthetic cookie headers and delays verification in both languages. Both browser scripts passed syntax checks. Browser execution is delegated to CI because local Playwright and the Chromium binary were absent.

Physical iPhone Safari and Android Chrome require a matching approved LAB build and test accounts. On each, interrupt code verification after submission, recheck once, and verify that another account never opens and no code is resent. No external provider, email delivery or live account linking was tested. Legacy account connection is disabled on isolated LAB.

## 1 January 2027 | Returning from a provider when the completion reply stalls

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/ffc0ea3290a0c9e6166a242e18a9b13984c438aa) on b2caa3bd, based on isolated LAB v190 (b21c4716).

The standalone callback clears the grant from the address bar and sends one same-origin completion request. If the response reader ignored cancellation after headers, the 30-second timer left the page on “Completing sign-in” and held the cookie lock. If headers arrived after the deadline, the page could still follow the late destination.

The callback now shares the sign-in page's abortable reader. It waits for the cookie-writing fetch to settle before releasing the lock, so a transport that ignores abort before headers can still delay recovery. After headers, expiration returns to the localized sign-in page even if the body never resolves. A timeout does not establish whether the session cookie changed. The error page avoids opening a shared session and allows manual email entry without repeating the exchange.

- Run `node --test --test-name-pattern='mobile OAuth completion' tests/standalone-account-ui.test.mjs` in the standalone app. Four cases failed on the parent. Both language controls passed. All six and the rest of the 543 account UI tests passed after the change on Node 24.24.0 with synthetic requests, clocks and locks.
- The Chromium fixture in `scripts/oauth-browser-smoke.mjs` simulates a stuck JSON reader after synthetic cookie headers, checks removal of the code, waits for localized recovery and requests a fixture email code only on an explicit click. Both browser scripts passed syntax checks. Local Chromium's launcher had no executable behind it, so browser execution is delegated to CI.
- Physical iPhone Safari and Android Chrome, dedicated provider test accounts and an approved matching LAB build were unavailable. On those devices interrupt the return from a test provider, confirm no late navigation or duplicate exchange, then verify the email fallback. No real provider or email delivery was exercised.

## 1 January 2027 · Leaving a mobile provider callback

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/ec690341b6a8eea3f3daa306d8aad09ba1417584) on b29ba18d, based on isolated LAB v190 (b21c4716).

A callback restored from memory could exchange its old code after the user left while the cookie lease was being acquired. Leaving while the response or lease release was pending could also allow a late redirect into the workout. The old document had no way to tell that the user had moved on.

The callback now retires on pagehide. It skips a delayed exchange, aborts an outstanding read and suppresses both late redirects. A submitted exchange may already have changed the cookie. The lock still waits for the transport to settle through headers. A confirmed change signalled before lease release remains valid. On a persisted pageshow the callback returns to a blank localized email form with the original return path, without checking shared sign-in status or consuming a newer code or language marker.

- Run `node --test --test-name-pattern='mobile OAuth completion leaves' tests/standalone-account-ui.test.mjs` in the standalone app. All eight HE/EN cases failed on the parent. All 551 account UI tests passed after the fix on Node 24.24.0, using synthetic lifecycle events, IndexedDB, requests and sessions.
- The Chromium fixture in `scripts/oauth-browser-smoke.mjs` dispatches simulated page transitions after cookie headers, checks the markers and verifies that only an explicit click starts a new fixture email request. Both browser scripts passed syntax checks. Chromium is unavailable locally because the launcher has no browser executable. See the candidate CI run for browser results.
- Real back/forward caching and provider exchanges remain unverified. On physical iPhone Safari and Android Chrome, leave a delayed provider return, start another test sign-in, then go Back. Check the original language, blank email form, no repeated exchange or unexpected navigation, and the newer request on Forward. Dedicated devices, provider test accounts and an approved matching LAB deployment were unavailable.

## 1 January 2027 · Interrupted confirmation when connecting an existing account

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/672d3c1ef81b74a534e2778c2bfc2a54972183c5) on dd97dc4b, based on isolated LAB v190 (b21c4716).

This concerns the existing-account bridge when configured. The bridge remains disabled on isolated LAB. In a synthetic sign-in, a stalled confirmation request or a response that hung after headers kept the page locked. A missing receipt or server error left a single-use proof available to submit again. An incomplete inspection could also display a confirmation with missing identities or a destination different from the one on the sign-in panel.

The form now requires both addresses and compares the destination to the signed-in address when available. The link endpoint returns no cookies. Its 20-second deadline covers both transport and body, even if cancellation is ignored. A timeout does not determine whether the write succeeded. An uncertain reply clears the proof, identities and consent. The user can explicitly check the original session status. An unconfirmed reply permits another status check only. A matching linked session can continue, a matching unlinked session returns to account options without the old proof, and a replaced session or missing context requires a fresh sign-in. A linked status alone does not identify which enrollment action completed.

- Run `node --test tests/standalone-account-ui.test.mjs` from the standalone application. All 30 initial regression cases failed on the parent. With two more missing-context checks, all 583 tests passed locally on Node 24.24.0, using synthetic requests, clocks and accounts.
- Both browser scripts passed syntax checks. The Chromium fixture serves a local bridge-enabled page with fictional addresses, holds the response past the deadline and changes sessions before recheck. It checks for a single submission, scoped lookup and no late redirect in HE and EN. Browser execution runs in CI because the local Chromium executable is unavailable.
- Physical iPhone and Android devices, a bridge-enabled test environment and dedicated test identities were unavailable. Real account linking, provider sign-in and device recovery remain unverified. No bridge settings, user data or permissions were changed.

## 1 January 2027 · Browser lock delay before mobile sign-in

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/f7341e1f0f3b8f74779e74879c0aff255853c3d9) on db8c0506. Isolated LAB v190 at b21c4716 includes #140 and predates this candidate.

Delaying the Web Locks callback left the form disabled indefinitely, before any HTTP timeout could start. Returning from a provider could also stall before the exchange. This was reproduced with synthetic callbacks. The frequency on physical phones is unknown.

- The wait for the browser to grant entry now uses the same 2.5 seconds as the IndexedDB lease checks. Once the callback starts, that timer is cleared. Existing cookie writes keep their lock while awaiting headers.
- If entry times out, a late grant does nothing. The sign-in page preserves the code and offers a manual retry in the current language. A provider return goes back to sign-in without exchanging the stale code.
- In the standalone app, run `node --test tests/standalone-account-ui.test.mjs`. All ten new HE/EN cases failed on the parent. The 593 tests including those ten passed locally on Node 24.24.0. A further focused test passed for a late SecurityError during a manual retry, with only one send and no early unlock.
- Both browser scripts passed syntax checks. The mobile Chromium fixture delays entry before a code check, advances the clock and then delivers the late grant. Verify that only an explicit retry sends the code. Browser execution requires CI because this workspace lacks the Chromium binary.
- Physical iPhone and Android recovery, email delivery and external sign-in still require devices, dedicated test identities and a matching approved environment. All local requests and accounts were simulated.

## 1 January 2027 · Returning to sign-in after an account connection is denied

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/bf79d91273bfdfd0776eb456ddb79df1e74928f7) on 675a8eee. The isolated LAB baseline is v190 (b21c4716) and includes #140.

With the legacy connection UI enabled in a synthetic fixture, an expired session during inspection left the registration panel on screen. Rejecting the connection at confirmation left the review and both email addresses visible. The server had refused the request. This reproduction concerns stale UI on the same device. No account transfer or real-world disclosure was observed.

- A 401, 403 or 412 on inspection or confirmation now clears the account panel, both review addresses, the typed address and consent. The user can return to blank email entry without reading or signing out another session. Network failures with an uncertain outcome still use the existing scoped check.
- All 12 denial cases in Hebrew and English failed on the parent. Two more cases caught the typed address left in the hidden email field in the first fix. All 608 account UI tests passed locally on Node 24.24.0 with `node --test tests/standalone-account-ui.test.mjs`.
- The Chromium fixture simulates a 403 after explicit confirmation at 390 × 844. It checks cleared addresses and consent, one submission, no extra session read and a blank form. The script passed syntax checking. Playwright is unavailable locally. See draft #158 for CI results.
- Isolated LAB disables the legacy bridge. Physical iPhone and Android, real account connection and provider behavior require devices, dedicated test identities and a matching approved environment. No bridge setting or real account was changed.

## 1 January 2027 · Mobile recovery after account access is denied

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/149b04d0a9fc15330b4d632679bb422e308717f7) on fbc286c4, based on isolated LAB v190 (b21c4716).

The gateway can return HTTP 403 when enrollment closes or verified identity details are unavailable. With synthetic replies, verification showed a wrong-code message even though the code could already have been consumed. Registration left the account panel visible. After a lost registration response, a denied status check offered the same check indefinitely with no way back to email entry.

- A definitive denial during verification, registration, connection startup or a related account check now offers a local return to blank sign-in in Hebrew and English. It clears the address, code, consent and pending action. It neither revokes the browser session nor repeats the submission. A denied status read cannot tell us whether the earlier write completed. Transient errors retain the scoped check.
- All 14 new cases failed on the parent. All 622 tests passed locally with Node 24.24.0 and `node --test tests/standalone-account-ui.test.mjs`. They cover direct denials, interrupted responses and panel reload. The connection cases simulate a legacy bridge unavailable in isolated LAB.
- `node --check scripts/oauth-browser-smoke.mjs` passed. The 390 × 844 Chromium fixture now includes registration denial, a single submission, cleared consent and a return to blank email entry. Playwright is unavailable locally. See draft #158 for hosted checks.
- No physical devices or dedicated external provider sessions were available. Signed-in acceptance requires a matching approved LAB deployment. No real account, access setting or deployment changed.

## 2 January 2027 · Confirming a silently filled email code

[Fix and regressions](https://github.com/drtamireilam-lgtm/Doctorcoach/commit/1fb449f95aefc50995a5308f0c3b47271d0c33dc) on 2ff8370b, based on isolated LAB v190 (b21c4716).

A keyboard or password manager can set the code field directly without an input, change or composition event. With a synthetic challenge, assigning grouped Arabic-Indic or fullwidth digits left the field outside the required ASCII pattern at confirmation. Native validation takes place before the form's submit handler can run.

- The verification button now applies the existing whole-code normalization on activation, including implicit activation via Enter. The browser still checks the pattern. Invalid or overlong values stay intact. The click handler does not send a request.
- Both HE and EN regressions failed on 2ff8370b. All 624 account UI tests passed locally with Node 24.24.0 and `node --test tests/standalone-account-ui.test.mjs`. They check the leading zero, malformed values and a single submission bound to the active challenge.
- `node --check scripts/oauth-browser-smoke.mjs` passed. The hosted Chromium fixture at 320 × 568 assigns values without edit events, rejects nine digits and checks one normalized request via button (HE) or Enter (EN) against a local stub. See draft #158 for hosted results. A runnable Chromium binary was unavailable locally.
- Device autofill, actual email delivery and real provider sessions remain unverified. They require physical iPhone and Android devices, dedicated test identities and a matching approved environment. No deployment or real account change.
