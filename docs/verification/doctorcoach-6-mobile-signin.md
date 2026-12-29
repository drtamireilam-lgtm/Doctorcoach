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
