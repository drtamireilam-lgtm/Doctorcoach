# Dedicated, rate-only Steps LAB D1 (not provisioned)

The participant and independent-operator ingress Workers must have only their
specific private role service binding and a **separate** D1
`STEPS_REVIEW_RATE_DB`, with a protected, independently generated 32-byte
review-rate HMAC secret. Both roles use the same rate-only D1 for counters,
with separate role prefixes and quotas. Do not bind the main steps app/identity
D1, a shared staging database, the broker's Durable Object, the signer, or
any other application resource to these ingress Workers.

`0001_rate_only.sql` is the complete initial schema for a new, empty,
explicitly verified rate-only D1. It belongs outside both the app's Drizzle
migrations and its standalone identity migrations. Apply it directly to the
fresh rate-only D1 (not through a shared migration runner that creates other
user tables). The ingress checks its schema-object allowlist on each request:
the rate table, its SQLite-generated primary-key index, and the exact
`_cf_METADATA` internal table observed in disposable D1. Missing rate objects
or additional tables, views, triggers or indexes are denied before counter
writes and role RPC. The exact SQLite-stored rate table definition (column set,
primary key and CHECK constraints) must also match the SHA-256 fingerprint
tested against the checked-in migration in SQLite and disposable D1. Apply the
file verbatim; an alternate or reformatted stored definition is not accepted.
If a remote runtime exposes other provider metadata or normalizes DDL
differently, keep the ingress disabled until independently verified. This
does not protect against a concurrent privileged DDL writer or establish
database identity or ownership: an independent operator must verify the actual binding and destination database
ID before applying this schema to the fresh rate-only database. Verify the
app database ID is different, that ordinary identity/medical/steps tables
are absent from the rate-only database, and that the rate table is absent
from the app database. Rehearse and verify backup/restore separately.
Do not apply the schema remotely until these checks pass.

The schema holds only role-specific fixed-window counters and HMAC digests,
not raw sessions, health values, device identifiers or enrollment approvals.
Existing general auth rate counters remain unchanged. The counters are
pruned on incoming review requests; the dormant LAB code has no periodic
retention guarantee when the ingress is idle.

The local synthetic D1/RPC smoke uses two disposable D1 databases and
explicitly tests an accidental app DB binding and an unexpected table, view
or index in the rate DB, and a same-named table with missing constraints,
then a separate working rate-only D1 with concurrent per-role limits and
expiry. The fast SQLite regression also tests a stray trigger, altered
constraints or columns, late column drift, and the case where the rate
schema is incorrectly applied to an app DB.
None is evidence of deployed routing or physical-device acceptance.
All activation gates remain OFF.
