# DoctorCoach account migration preparation

Status: development preparation only. No old-runtime route is installed, no real
user backup is obtained by this package, and no pilot or production data is
changed. Do not enable the existing Staging legacy-bridge flag yet: its current
issuer is intentionally synthetic and no trusted old bridge is installed.

Validation of this preparation: 1,117 automated Node tests passed, 0 failed or
skipped; TypeScript and standalone production build passed. The built Worker
runtime smoke passed with a synthetic provider and disposable local D1/R2.
Six new route/key/handoff regressions cover disabled configuration, origin/CSRF
checks, forged identity, trusted session failure, dual-proof signing and key
bundle overwrite protection. These are preparation results, not live migration
evidence. The available Sites connector exposes table reads but no complete
database/private-object backup operation; a consistent provider export still
needs to be obtained through the authorized source backup mechanism.

## 1. Inventory and actual backup

Record the exact old application version, trusted identity issuer, D1 database
binding/provider, private object storage binding/provider, configuration and
ownership columns. Get these from the authorized source environment, never by
guessing from a matching email. Keep source and target resource IDs distinct.

Obtain a complete consistent source database export and a private object export.
The existing pilot uses Sites; access to GitHub and the new Cloudflare account
does not itself grant access to that pilot's underlying database or buckets.
Use the pilot provider's supported private backup/export mechanism. If a complete
source export cannot be obtained, stop migration; reading some API pages or
table rows is not a verified backup. Do not send source exports through chat.

For private objects, retain every exact key, owner reference, byte sequence,
content type, disposition, caching attributes, custom metadata and storage class.
Consume all pagination and record a complete manifest using the contract in
`CLOUDFLARE-SETUP.md`. Include deletion-journal objects. Preserve source files
unchanged and access-restricted. Record export time, source version, checksums,
counts and the provider's consistency boundary. A source export taken while
writes continue is not a final cutover snapshot.

The current new-account Staging database is not an empty migration target now:
it contains a test account and workout. Do not overwrite it. Use a NEW dedicated
restore target for rehearsals and real migration. Do not combine standalone and
legacy accounts or grant additional roles merely because emails match.

## 2. Restore and independently verify

Restore the actual source export into a separate test database/storage namespace,
without redirecting existing users. Export the restored database and objects
again. For local SQLite inspection copies, use Node >=22.13:

```sh
node standalone/scripts/snapshot.mjs compare source.sqlite restored.sqlite source-objects restored-objects
node standalone/scripts/r2-preservation.mjs source-manifest.json source-objects restored-manifest.json restored-objects
```

The first command verifies database integrity/foreign keys, original table rows,
schema and bytes. Additive identity tables are deliberately excluded, so do not
use it as proof that identity/session tables were backed up. New application
tables are allowed; original application tables must remain identical.
The second command independently verifies every manifest entry, file digest and
object metadata. Both must pass. Neither command exports, restores, uploads or
changes a cloud resource. Convert SQL exports to local SQLite with a controlled
offline SQLite tool; never execute an unreviewed export against a live database.

Retain before/after counts, byte digests, test logs and operator timestamps in a
private migration record, without clinical contents in public reports. Rehearse
source backup -> new target restore -> independent compare -> rollback before
allowing any existing-user writes on the new platform.

## 3. Signing keys for an isolated rehearsal

Create a new directory OUTSIDE the Git checkout. Example in PowerShell:

```powershell
node standalone/scripts/prepare-link-keys.mjs "$env:LOCALAPPDATA\DoctorCoach-Link-Rehearsal-Keys"
```

The command creates two independent Ed25519 pairs and refuses an existing output
directory. It prints no secrets and uploads nothing. On Windows, ensure the
directory inherits private user-only permissions; POSIX mode bits alone do not
establish Windows ACL protection.

| File | Destination after secure configuration approval |
| --- | --- |
| old-runtime-secrets.json | Isolated OLD runtime: legacy private signing key and new-runtime public verification key |
| new-runtime-secrets.json | Isolated NEW runtime: new private signing key and legacy public verification key |
| public-keys.json | Public verification material only |

Never copy either private key to the other runtime, the browser, Git or chat.
Use provider secret storage. Do not regenerate keys on a working environment:
rotation requires an explicit plan for in-flight proofs and a rollback window.
Use separate pairs for rehearsal and production.

## 4. Trusted old-runtime integration candidate

`legacy-route-candidate.ts` exports a disabled-by-default route factory. It is
NOT imported by `worker.ts` or installed at an application route. In an isolated
copy of the OLD application, a framework route at `/account/migrate` can call:

```ts
const route = createLegacyMigrationRoute({
  enabled: false, // enable only in an isolated rehearsal with verified config
  oldOrigin: pinnedOldOrigin,
  standaloneOrigin: pinnedNewOrigin,
  legacyIssuer: exactOriginalIssuer,
  externalPublicKey: parsedNewPublicKey,
  legacyPrivateKey: parsedOldPrivateKey,
}, async () => {
  const user = await getChatGPTUser(); // OLD trusted server-session adapter
  return user ? {userId:user.userId,email:user.email} : null;
});
export const GET = route;
export const POST = route;
```

This sketch requires the old app's genuine trusted server-session context.
Do not replace it with request headers from a public origin, query parameters,
email lookup, a browser callback or the new standalone account adapter. Confirm
the platform's header trust boundary and route authentication in the isolated old
runtime before installation. Missing session services deny access.

Pin distinct canonical HTTPS origins and exact issuer. Configure the new gateway
with the reciprocal keys and `DC_LEGACY_ORIGIN` set to the isolated old origin.
The Worker constructs only `/account/migrate` on that pinned origin; no
production-old URL is assumed. When the bridge flag is enabled, a missing,
noncanonical or same-app old origin fails closed. Leave the flag false until
all rehearsal configuration is verified.

## 5. Browser rehearsal matrix

- Complete restored legacy plan/history, private file access and medical consent
  checks before any linking. Record original owner IDs privately.
- Sign in to a fresh external identity. Authenticate independently to the old
  test app. Inspect both accounts; only explicit confirmation signs the old
  ownership proof. The new UI separately requires confirmation before linking.
- Verify the new external identity resolves to the original owner ID and retains
  original program, completed sets, RPE, history, medical consent and private files.
- Recheck trainee/coach/doctor/admin boundaries, cross-coach isolation and revoked
  consent after linking. Linking must not create a staff role.
- Reject missing/expired/wrong-audience proofs, wrong target, forged headers,
  cancelled confirmation, replay, blocked owner and external identity already
  attached to another principal. Test receipt/storage failures and retry.
- Confirm pending proof data is removed from the address bar, not logged, not
  stored in local storage and not sent via analytics/referrer headers.
- Test two browsers/phone, refresh, logout and old-token replay; retain actual
  results separately from synthetic automated test results.

## 6. Cutover and rollback preparation

Keep the old app available and unchanged throughout preparation. Do not change
DNS, migrate real users, install the pilot bridge or merge PRs without the user's
separate approval. Establish a maintenance/write-consistency window, take a final
verified backup, restore/compare again and document the rollback version and
resources before cutover. Local synthetic backups do not satisfy these checks.

If a rehearsal fails, stop new linking and writes to the isolated target. Keep
failed-target evidence; do not delete aliases, remap owners by email or rerun
imports over occupied databases. Restore a separate clean target from the
verified backup and compare again. The unchanged source remains authoritative.

After a future real cutover, reverting Worker code alone does not undo new user
writes. Reconcile target-only writes under an approved recovery plan before
redirecting users back; never restore an older backup over newer user data.
Disable new linking on both sides while preserving existing aliases/receipts and
backups. Do not revoke all user sessions or signing keys as an improvised rollback.

The release gate must continue to fail until actual provider backups/restoration,
trusted bridge, browser linking, secrets, TLS/domain and rollback evidence exist.
Do not tick evidence flags based on this preparation package.

## Retrospective workouts — migration 0061 (not applied remotely)

The retrospective-workout PR requires exactly `drizzle/0061_retrospective_workouts.sql`: an additive nullable `training_sessions.retrospective_json` column, a private versioned draft table and its account-deletion barriers. Existing completed session bytes and timestamps are not rewritten. No generic historical migration replay or ledger insertion is authorized. Review the actual LAB baseline and backup/recovery evidence, obtain separate exact-source migration/deployment approval, apply only the reviewed missing objects, then verify structure and auth/ownership boundaries before exposing the feature. Code rollback leaves the additive data/schema intact; do not drop private drafts or historical metadata as an automatic rollback. The SQL was exercised only in disposable local databases.

## Historical correction journal (Workout Experience follow-up)

Migration `0062_retrospective_workout_revisions.sql` is additive and requires PR75 migration0061 first. It records private prior session versions before an atomic correction; it does not rewrite existing rows or migrate remote data. Review the actual target schema, backups and exact source separately before applying either missing migration or deploying. Account deletion removes journal rows before sessions; session deletion also cascades. Code rollback may leave this additive journal in place. Dropping it would destroy audit history and requires a separately reviewed retention decision. Only disposable synthetic SQLite databases were migrated here.

## Workout Experience integration stack — 0061, 0062, 0063

Review PR77–80 together above the existing PR75/76 base. These are application
schema migrations in `drizzle/`, not identity migrations in
`standalone/migrations/`. The isolated-staging Wrangler configuration points its
migration directory at the identity namespace. A generic `d1 migrations apply`
against that configuration does **not** establish that the workout schema exists.
Do not replay historical migrations or invent ledger rows to reconcile this.

| Order | Exact application file | Additive objects / compatibility |
| --- | --- | --- |
| 1 | `0061_retrospective_workouts.sql` | Nullable `training_sessions.retrospective_json`; private owner-keyed drafts and deletion barriers. Existing session JSON/timestamps stay unchanged. |
| 2 | `0062_retrospective_workout_revisions.sql` | Private journal, composite primary key `(session_id, version)`, owner index, session foreign key with delete cascade, insertion deletion barrier. Depends on0061 for the complete correction workflow. |
| 3 | `0063_program_rest.sql` | Nullable `program_items.rest_seconds`; integer0–1800 or NULL. Existing rows remain unspecified; zero explicitly means no rest. No backfill or session rewrite. |

Before any separately authorized LAB SQL/deployment:

1. Record the exact candidate commit and unchanged SQL checksums. The offline
   rehearsal emits SHA-256 after LF newline normalization for each file.
2. Obtain current schema metadata and verified backup/recovery evidence through
   the approved environment mechanism. Column names alone are insufficient:
   include `sqlite_master` definitions, column metadata, primary keys, indexes,
   foreign keys, CHECK clauses and triggers. Do not include trainee rows in the
   public review artifact.
3. Use `node standalone/scripts/lab-schema-preflight.mjs expected` to generate the
   expected metadata, then `... check metadata.json` against the authorized
   target metadata. Missing0061/62/63 objects must be reconciled explicitly.
   A partial or structurally different migration is a stop-for-review condition,
   not permission to rerun it. An empty ledger does not prove an empty database.
4. Establish that the pre0061 application baseline through0060 and the separate
   identity/management namespace are compatible. If an earlier migration or
   renumbered schema is missing, review it separately; the three workout files
   are not a repair for an unknown baseline.
5. After separate exact-source approval, an authorized operator applies only
   reviewed missing files/objects in the order above, verifies the complete
   structure and foreign-key/integrity results, and only then exposes code that
   reads the new columns. Do not deploy PR80 code against a schema lacking0063.
6. Run the synthetic LAB lifecycle and permission acceptance: import/edit/rest/
   reorder -> draft/revision -> assign -> active/past workout -> correction ->
   history/progress; interrupted saves and two-tab conflicts; revoked consent,
   cross-owner/coach denial and account-deletion cleanup. Record actual results
   separately from local fixtures. Physical Safari/iPhone remains a device gate.

Offline validation commands (no cloud client or remote writes):

```sh
node --experimental-strip-types --test tests/workout-stack-migrations.test.mjs tests/lab-schema-preflight.test.mjs
node --experimental-strip-types standalone/scripts/workout-migration-smoke.mjs
```

The first checks populated upgrades and partial0061/0062 states, all original
column values, declaration/DDL key consistency, constraints, cascade/deletion
barriers and fail-closed preflight. The second runs a populated upgrade on local
workerd D1. Its JSON explicitly reports the runtime date and target date.
Installed workerd currently cannot start the LAB's `2026-10-14` compatibility
date; the default is the existing runtime-smoke baseline `2026-05-15`.
`labRuntimeVerified:false` must not be presented as exact LAB-date
acceptance. Matching the requested date to configuration is not an attestation
of the running binary or deployed application. A supported newer local binary can be exercised explicitly with
`DC_MIGRATION_RUNTIME_DATE=2026-10-14`; this does not change deployment config.

For code rollback, retain the additive columns, drafts and journal. Stop new
workout edit flows, preserve all new writes and review compatibility of any
older program writer before enabling it; it may not understand rest metadata.
Code rollback is not a database restore. Do not drop the journal/rest column,
restore an older backup over newer records, or remove audit data automatically.
Destructive rollback requires a separate approved retention/recovery decision.
No remote schema, backup restore, merge or deployment is performed by these
commands or this review.

### Smart Program 9.0 (0071)
After the preceding application migrations, the reviewed release requires the
additive `drizzle/0071_coach_program_cycles.sql`. It creates one private planning
table, scope index and account-deletion insert/update barriers; no existing
program or training rows are modified. Include it in the structural preflight,
backup/restore verification and isolated staging acceptance before serving this
feature. Do not apply the remote migration or deploy without the normal release
gate and owner authorization.
