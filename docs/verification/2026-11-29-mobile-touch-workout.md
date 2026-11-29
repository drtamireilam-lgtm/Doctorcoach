# Mobile workout touch acceptance — 2026-11-29

Base: 4a8982d597ed85da571e21850ab61207550552b9 (isolated LAB integration).

## Scope
Real built Worker handlers and disposable local D1/R2, with Chromium 158 and the Playwright iPhone 13 viewport (390 CSS px), emulated touch, Hebrew RTL and English LTR. No physical iPhone, Safari, real provider, or live user data was exercised.

The first touch run exposed difficulty dragging a half-point RPE change on the narrow two-column range. The mobile layout now provides full-card-width ranges and 44 CSS px touch targets, with numeric inputs retained beside their labels. The target remains locked for coach-prescribed workouts. Both new touch journeys passed.

| Check | Hebrew | English |
| --- | --- | --- |
| Drag repetitions 35 → 1 → 10 | Pass | Pass |
| Drag RPE 6 → 8.5 → 6.5, keyboard decrement to 6 | Pass | Pass |
| 44px target, at least 55% viewport width, no horizontal overflow | Pass | Pass |
| Coach target RPE 8 unchanged | Pass | Pass |
| 60 kg × 10 at RPE 6 → 62.8571 kg next set | Pass | Pass |
| Four completed sets, fatigue ceiling 58, manual 57.125 preserved | Pass | Pass |
| Reload, re-login, history persistence | Pass | Pass |
| No browser JS errors, external requests or transport errors | Pass | Pass |

Reproduce after building the standalone LAB:

```sh
DC_PILOT_MOBILE_TOUCH=1 DC_PILOT_WORKOUT_ONLY=1 DC_PILOT_LANGUAGE=he node --experimental-strip-types standalone/scripts/pilot-acceptance.mjs
DC_PILOT_MOBILE_TOUCH=1 DC_PILOT_WORKOUT_ONLY=1 DC_PILOT_LANGUAGE=en node --experimental-strip-types standalone/scripts/pilot-acceptance.mjs
```

## Remaining manual iPhone acceptance
Open the existing LAB in Safari, sign in with the intended test account, open a test workout, drag reps and actual effort, confirm the target is unchanged, verify the suggested next set and reopen the workout. Check orientation, browser zoom/keyboard and installed PWA separately. Do not use a real trainee's workout for the test. The load algorithm remains restricted to its existing validated range; this change does not extend it or change production data.
