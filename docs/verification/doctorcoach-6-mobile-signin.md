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
