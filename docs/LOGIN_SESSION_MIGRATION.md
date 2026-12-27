# TASK-042I · Login session schema and migration plan

**TASK-042J · Rehearsed locally on 2026-12-21** — The [additive migration](../packages/database/prisma/migrations/20261221000000_login_sessions/migration.sql) has run only on disposable PostgreSQL 16. Shared deployment requires separate approval. The [session design](LOGIN_SESSIONS.md) defines authentication policy. This plan covers storage and how to prove that an upgrade preserves existing accounts. The [simulation](../apps/api/test/login-sessions.test.ts) supplies expected outcomes for concurrency tests.

## Continuous integration

The [CI workflow](../.github/workflows/ci.yml) runs the rehearsal after Prisma client generation and validation on pushes and pull requests targeting main. The step has a five-minute timeout. It creates its own disposable PostgreSQL container and runs before the separate migration checks against the CI service database. A failing rehearsal stops the verification job. To reproduce a failure, run the commands below.

## Reproduce the rehearsal

From the repository root with workspace dependencies installed and a local Docker engine, run the following commands.

```bash
pnpm --filter @scholaris/database db:validate
pnpm --filter @scholaris/database db:generate
bash packages/database/test/login-migration.sh
```

The [runner](../packages/database/test/login-migration.sh) starts a temporary PostgreSQL container on a random loopback port, overrides DATABASE_URL for the tests and removes the container on exit. It checks the two-migration history through TASK-042J. Update the expected history when adding another migration.

On PostgreSQL 16.16, both fresh and seeded databases passed repeat deployment, status, schema comparison, generated client reads and [constraint checks](../packages/database/test/login-constraints.sql). The upgrade preserved the original rows and created no login records. A conflicting lock triggered the five-second timeout. An injected error before COMMIT rolled back the DDL. A duplicate verifier rolled back credential consumption.

## TASK-042K · Concurrent transactions

The same runner compiles the [test-only transaction model](../packages/database/test/login-races.ts) and runs it on the upgraded database. Two Prisma clients use independent PostgreSQL connections at Read Committed isolation. A third connection verifies the specific blocker with `pg_blocking_pids` before the first transaction commits, then inspects committed rows. The expiry case also checks that the waiter was blocked before the deadline and remained blocked through expiry.

All 12 scenarios passed locally on PostgreSQL 16.16. Duplicate refresh produced one successor and a committed reuse revocation. Both orders of refresh against single logout, global logout and disablement denied subsequent use. Both orders of pending sign-in against global logout and disablement left no active login for that account. Re-enabling did not restore stale proof or credentials. The unrelated owner stayed active in every case.

These checks exercise synthetic transactions. Scheduled cleanup and deployment recovery still need testing. A regenerated Prisma client reads the new user columns by default. Apply the schema before deploying that client to a shared environment. Keep the internal BigInt epoch out of serialized user responses.

## TASK-042M · Authentication response compatibility

The runner enables the [Fastify integration test](../apps/api/test/auth-migration-integration.test.ts) on both fresh and upgraded databases. It injects HTTP requests into the application with the real Prisma client, temporary JWT keys and Turnstile disabled. The default API suite skips this opt-in test.

Registration, password login, refresh, account and full profile responses passed with the existing JSON contracts. The test stores a synthetic refresh verifier and an epoch above the JavaScript safe integer range, then checks response bodies and JWT claims for internal fields and fixture values. It also checks duplicate registration, incorrect passwords and unauthenticated profile requests. On upgrade, a locally signed test token exercises account and profile reads for the passwordless baseline fixture.

These checks cover the current JWT API. They do not establish server-side revocation, Google sign-in, browser cookie behavior or production log redaction.

## Prisma changes

Start from the [current schema](../packages/database/prisma/schema.prisma) and immutable [0_init migration](../packages/database/prisma/migrations/0_init/migration.sql). Keep UUID keys, mapped table names and quoted camelCase columns. Use Prisma DateTime with PostgreSQL timestamptz(3) for new instants. Leave existing timestamps alone. Fields are required unless marked with `?`.

| Model and table | Fields and relationships |
| --- | --- |
| User · users | Add `sessionEpoch BigInt @default(0)`, `disabledAt DateTime?` and the inverse sessions relation. Existing accounts start enabled at epoch zero with no sessions. Keep the epoch internal and exclude it from JSON responses. |
| LoginSession · login_sessions | `id UUID` primary key generated randomly, `userId UUID` referencing users.id, `epoch BigInt`, `provider AuthProvider` (LOCAL or GOOGLE), `createdAt`, `authenticatedAt?`, `expiresAt`, `lastSeenAt?`, `revokedAt?`, `reason SessionRevocationReason?` and the inverse credentials relation. Omit optional device descriptions initially. |
| RefreshCredential · refresh_credentials | Random `id UUID` primary key, `sessionId UUID` referencing login_sessions.id, `generation Int` starting at zero, `verifier Bytes` stored as bytea, `issuedAt`, `expiresAt`, `consumedAt?`. Store only a one-way verifier of the random secret. Never persist bearer values. |

Use cascading deletion on both foreign keys. Explicit account deletion removes all login material immediately. Before allowing live handoffs, require the deletion transaction to persist independent stop events that survive those cascades. Keep automation BrowserSession records and scholarship approvals outside this migration.

### Constraints and lookup paths

- Check both epochs and generation are nonnegative. Require `expiresAt > createdAt` and a session lifetime of at most 168 hours. Require proof time at or before creation, and activity and revocation times at or after creation when present. Allow earlier provider proof and absent proof. Never refresh proof or extend the deadline.
- Require revocation time and reason to be both null or both set. Propose enum values LOGOUT, REMOTE_LOGOUT, LOGOUT_ALL, REPLACED, REUSE, DISABLED, PASSWORD_RESET and COMPROMISE. Expiry follows the clock independently.
- Require a nonempty verifier, `issuedAt < expiresAt` and any consumption time in the half-open credential lifetime. Use unique indexes on verifier and on (sessionId, generation). In reviewed migration SQL add a unique index on sessionId **where consumedAt IS NULL**. This permits at most one unused credential per login. A revoked login can still have an unused row, so every authorization check must also validate the parent.
- Index login_sessions by (userId, createdAt, id) for owner listings and by (expiresAt, id) for bounded cleanup. The generation index supports credential lookup by parent. Avoid time-dependent index predicates.
- Represent ordinary keys and indexes in Prisma. Keep the partial index and CHECK constraints in the migration SQL and test them directly after subsequent migrations. The transaction must enforce cross-row rules including equal parent and credential deadlines, matching epochs at issuance and exactly one initial credential. Do not tie the stored epoch to the mutable user epoch with a foreign key.

## Transaction boundaries

1. Use the primary database. Verify external proof outside locks, then lock affected users in UUID order, sessions in UUID order and finally credentials. Resolve identifiers first and repeat ownership and status checks under lock. Sample database wall time **after** lock waits. Reject at the exact expiry instant. A database failure denies the operation with a retryable service error.
2. On sign-in compare the captured epoch and enabled state again. Insert session and generation zero together. On browser replacement revoke the previous login in the same transaction. Issue credentials only after commit.
3. During rotation consume the unused row before inserting the next generation with the original deadline. An insert failure rolls back consumption. For a known consumed verifier, commit revocation before returning denial. Throwing inside the transaction would undo revocation. Unknown verifiers cannot revoke a login. Never retry an uncertain rotation automatically.
4. Serialize logout and disablement with rotation. For global revocation advance the epoch and revoke all remaining active logins together. Re-enabling preserves the new epoch. Check the current role and session again inside sensitive writes. Keep viewer issuance disabled until grant invalidation and durable stop delivery can join this transaction.

## TASK-042L · Cleanup rehearsal

The same runner executes the [cleanup fixture](../packages/database/test/login-cleanup.ts) on the upgraded database before the concurrency tests. It uses a fixed cutoff and limits deletion to two generated owners. Each of 506 sessions has a consumed credential and an unused successor.

1. A separate connection locks the oldest expired session. The first transaction deletes the next 500 eligible sessions in expiry and UUID order, including a tie across the batch boundary.
2. The next transaction deletes three sessions, including one expiring exactly at the cutoff. An injected exception before commit restores those sessions and their credentials. The first batch stays committed. Retrying removes the three families.
3. An empty batch while the lock is held still leaves one expired session. Releasing the lock allows the next pass to remove it. A further pass changes nothing.
4. The active and revoked sessions expiring one millisecond later keep all four credentials until the clock advances. At that deadline both families are removed. The user accounts survive cleanup.

The rehearsal passed on PostgreSQL 16.16. An empty batch with SKIP LOCKED cannot establish that the backlog is clear. A future job should check overdue records separately and revisit skipped rows on a later run. No job is scheduled.

## Retention proposal

Keep consumed verifiers and revoked sessions through the original deadline for reuse detection and repeated logout. Deny expired sessions immediately regardless of cleanup lag. Propose an hourly job deleting up to 500 expired parents per transaction in (expiresAt, id) order, skipping locked rows and repeating in bounded batches. Cascade deletion removes their credentials. Monitor oldest overdue expiry and failed batches. Retry after interruptions and verify backlog recovery. These intervals and batch sizes need review against measured volume.

Keep aggregate counts separate from credentials. Exclude tokens, verifiers, provider assertions, cookies, IP addresses, full user agents and student data from logs and test artifacts. Review backup retention and restore procedures before activation. After restoring an older snapshot, invalidate restored sessions and require fresh login before reopening access.

## Rehearsal on disposable PostgreSQL 16

The following matrix includes future behavioral checks beyond the completed schema rehearsal. Use isolated databases with synthetic data, dedicated credentials and no connections to shared services. Verify the target host and database before every write. Use the [database package scripts](../packages/database/package.json) and [deployment procedure](DEPLOYMENT.md). Record the revision, migration checksums, status, counts and sanitized assertions. Destroy only the disposable fixtures after testing.

| Exercise | Required result |
| --- | --- |
| Fresh install and upgrade | Apply the full history to an empty database. Separately apply only 0_init, seed local and Google users, roles, profiles and applications, then upgrade. Compare all original columns and relations before and after. No login rows are fabricated. Both paths converge and a second deploy has no pending work. |
| Schema fidelity | Run db:validate, db:generate, db:status and db:diff. Require clean status and zero diff. Inspect pg_constraint and pg_indexes for checks, foreign keys, uniqueness and the partial predicate. Attempt invalid timestamps, duplicate generations, duplicate verifiers, two unused rows and orphan inserts. Each must fail independently. |
| Concurrent clients | Use two independent connections with explicit barriers, bounded lock waits and both commit orders. Race refresh against logout, duplicate refresh against itself and pending sign-in against epoch change. Inspect committed state from a third connection. At most one rotation succeeds, reuse revokes its successor and no revoked login authorizes work. An unrelated owner remains active. |
| Failure and deadlines | Fail between consumption and insertion and verify rollback. Hold a lock across expiry and require denial after release. Drop the reply after commit and present the old verifier again. Confirm durable revocation. Test expired-access logout, re-enable and account deletion. |
| Cleanup and compatibility | Seed expired, revoked but unexpired, active and locked rows. Run cleanup twice, release locks and rerun. Only expired families disappear. Check owner-scoped listings, old client reads, generated client response serialization and absence of secret markers in logs. |

Database fixtures can verify constraints and transaction ordering. Repeat the behavioral cases through the real API once implemented. Browser cookie, CSRF, cross-tab and viewer delivery tests remain separate release gates.

## Release and recovery

1. **Prepare** a new forward migration in a separate reviewed change. Inspect SQL for unexpected drops, rewrites and changes to unrelated tables. Rehearse lock contention on users with a bounded lock timeout and confirm rollback on failure. Review backup recovery and the rehearsal evidence before targeting any shared database.
2. **Expand** using the [starting-state checks](DEPLOYMENT.md#choose-the-databases-starting-state). Stop on drift or unknown history. For untracked tables follow the separately approved baseline process. Never replay 0_init over existing tables. Run db:deploy, db:status and db:diff in order, then repeat catalog checks. Leave enforcement and viewer starts off during expansion.
3. **Activate separately** after compatible API and web releases, cookie review, retention approval and a decision on pending submissions. Notify users, drain old instances and require a new sign-in. Reject legacy refresh and sid-less access together. Verify two-device logout, refresh conflicts, authorization latency and error rates before widening traffic.
4. **Recover** by stopping rollout on failed SQL, drift, data mismatch or unexpected access. Preserve sanitized diagnostics and inspect migration history before any repair. Before activation the previous application can use the expanded schema after compatibility checks. After activation retain enforcement and roll back only to a compatible release. Suspend protected operations if none is available. Never drop session tables or restore legacy token acceptance as a rollback shortcut.
