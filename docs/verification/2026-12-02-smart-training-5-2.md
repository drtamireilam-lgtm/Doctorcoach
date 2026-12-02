# Smart Training 5.2 — next-set load clarity and explicit reconciliation

Base: latest integrated LAB feature branch `feature/navigation-refresh-20261130` (`171125a7fd1f47ac0c1dea99c4d6f992c5d0f939`). Development branch only. No production release, live data changes, migrations, or model-coefficient changes.

## Changes
- The active next working set identifies initial, manual, automatic, previously automatic-but-incompatible, and already-entered actual-effort loads. A stale load remains exactly as recorded, but is no longer described as a current recommendation. When a compatible new estimate exists, the trainee can explicitly apply it via the existing draft/auto-save flow; when evidence is insufficient or pain blocks the calculation, there is no numeric recommendation or refresh action.
- The shared engine checks both stored and current data, including the target and rep count, without changing equipment-step rules. Because an old load does not record its equipment increment, compatibility checks the supported kg/lb increments and continuous mode rather than incorrectly flagging a valid rounded recommendation as stale.
- Next-set display distinguishes a model estimate, the actual next-set effort/rep target, and a retained manually chosen weight. The previous completed set stays authoritative; the coach's prescribed target remains locked where it already was. No premature “no recommendation” message before the trainee enters actual effort.
- If actual effort has already been entered for an unfinished next set, the shared engine refuses a new recommendation, including the explicit server nextLoad action. This prevents an old action from resetting that entered effort. Explicit manual load choice and existing manual/automatic provenance, save/reload, version/ownership/consent checks and plan snapshots are preserved.

## Acceptance
- Focused shared-engine, existing 5.1, UI and SQLite-backed state tests: 59/59.
- Full suite: 2,446/2,456 passed. Ten existing failures (nine import-upload error fixture tests lacking a useRef mock; one populated pre-0061 migration assertion) reproduced on the unchanged base in a separate worktree. No unrelated test relaxed or skipped.
- TypeScript and isolated LAB build with static target guard passed.
- HE/EN synthetic browser component matrix at 320/390/430/768/1280px exercised the stale-load button and verified the updated number; no browser JS errors, external requests or horizontal overflow.
- Built Worker, disposable local D1/R2, synthetic accounts, iPhone 13-size Chromium touch: both languages exercised 60 kg × 15 at actual RPE 6 / target 8 -> 61.5 kg, corrected predecessor at actual RPE 9 with auto-next disabled, stale state shown, explicit updated estimate 59.25 kg persisted, prior RPE restored, fatigue ceiling 58 kg, manual 57.125 kg persisted through reload, completed workout and history. Real coach target remained locked. The first pilot run's history locator was hidden by the existing progress topic tabs; test now selects the visible Strength & workouts category instead of waiting for a hidden panel. Existing unrelated synthetic medical-timeline SQL warning observed, not changed here. All actual workout/touch checks completed on the corrected pilot and no browser, transport, or external-request errors occurred.
- Not physical Safari/iPhone, no live account acceptance. Existing heuristics are bounded product estimates, not individual strength measurements or prospective clinical validation.

## Reproduce
```sh
cd apps/doctorcoach-standalone
node --experimental-strip-types --test tests/set-load.test.mjs tests/smart-training-5-1.test.mjs tests/smart-training-5-2.test.mjs tests/smart-workout-ui.test.mjs
pnpm run typecheck
DC_ISOLATED_STAGING_BUILD=true pnpm run build:standalone
node standalone/scripts/check-isolated-staging.mjs dist/server/wrangler.json
DC_CHROMIUM=/path/to/chromium node --experimental-strip-types scripts/smart-training-browser.mjs
DC_CHROMIUM=/path/to/chromium DC_PILOT_HIGH_REPS=1 DC_PILOT_WORKOUT_ONLY=1 DC_PILOT_MOBILE_TOUCH=1 node --experimental-strip-types standalone/scripts/pilot-acceptance.mjs
```
