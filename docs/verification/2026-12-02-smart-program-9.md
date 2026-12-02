# Smart Program 9.0 — multi-week cycle planning

Base: Smart Coach 8.0 (a853b4d0c4090aa0b101aa4da8519bb918f70f9a).

## Audit: reuse existing workflows
- Private reusable template library, copy between authorized client files through sanitized templates, workout-day/program copying and exercise duplication, general starter templates, configurable Smart Program generator, import tools, private autosave, per-exercise quick dose editor, trainee preview, reviewed publication and historical versions already exist. No duplicate replacement workflow.
- New: persistent private per-trainee cycle planning, block/week calendar, snapshot capture/restore, clone and reorder blocks, optional link to an actual published version, comparison of blocks and published versions, selected current-day batch dose editing.
- Support a single coach/owner operating independently. No reliance on named team members and no alteration of any staff account, roster or existing permissions.

## Details
- Up to 20 cycles per owner/client/workspace, 12 blocks, 52 total weeks, 1–26 weeks per block, up to 30 exercises per block, bounded 256 KB payload. Block dates are contiguous calendar dates from the chosen start date, with the current week/phase calculated via Israel date. Weeks share the block prescription until manually changed; no automatic scheduling, publication, progression or assignment. Calendar phase is distinct from actual active/published program status.
- Capture current editor contents in a private block, save separately, load saved block into existing private autosaving editor, and separately review/publish. Published links are resolved server-side from the actual scoped persisted program (never caller-supplied title/items); cardio privacy redaction and recheck reused. Historical programs and workout logs remain unchanged. Manual link to published program is supported; no automatic link after publication.
- Batch edits validate all selected compatible resistance exercises for the current day before applying any edit; canonical RPE, sets, reps and rest supported, complex per-set prescriptions remain individual. Version/block comparison uses occurrence identity and separates added, removed, changed and unchanged prescriptions.
- Scope checks on read and atomic write: owner identity, current coach/clinic or licensed workspace relationship, health consent and deletion barrier; optimistic versioning; no-store API. Account deletion purges subject-owned or subject-specific cycle rows; unpublished private planning is not published to trainee views. Additive migration 0071 must precede serving this feature.

## Verification
- TypeScript: pass.
- Focused domain, UI, account-deletion, template/copy/revision/autosave and batch regressions: 55/55 pass (12 new).
- Full suite: 2521/2531 pass, same ten known baseline failures (nine import upload fixture useRef mock errors and one workout-stack migration assertion). No new failures.
- Isolated build, static isolated-config validation and built Worker HTTP smoke passed. New real local D1 HTTP checks verify cycle persistence, version conflict, owner isolation, no-store and denied unrelated coach/trainee access. All test data synthetic.
- HE/EN mobile/desktop browser acceptance added to CI. Local browser launch blocked by missing /usr/lib/chromium/chromium (exit 127), visual QA remains pending.
- No remote migration or production deployment.
