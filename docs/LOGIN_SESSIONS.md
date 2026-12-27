# TASK-042G · Server-side login sessions and revocation

**Design proposal · 2026-12-21.** Updated 2026-12-22: [opt-in cookie sessions](AUTH_CUTOVER.md) now connect the API and web client. The original gap analysis below describes the legacy mode. No production activation or live viewer.

## Recommendation

Give each successful sign-in its own PostgreSQL login session. Keep the existing 15-minute access JWT and seven-day maximum refresh lifetime. Require a live session check for every protected API request. Bind a viewer to the exact login session that opened it. A student can then sign out one browser without disconnecting another, or sign out everywhere.

A **login session** authenticates a person to Scholaris. A **handoff** authorizes temporary control of one portal browser. A **BrowserSession** records an automation attempt. None of these grants permission to submit an application. Keep the [manual portal path](INTERACTIVE_HANDOFF.md) available throughout rollout.

**Next decision.** Review the [authentication cutover plan](AUTH_CUTOVER.md). The [session migration](LOGIN_SESSION_MIGRATION.md) passed a disposable database rehearsal. Shared database deployment, browser credential migration, forced sign-in at cutover and live viewer integration below each require separate approval.

## Current behavior and gaps

- The [auth service](../apps/api/src/modules/auth/auth.service.ts) issues tokens on registration, password login and Google sign-in. Refresh verifies a token and looks up the user. A new access token carries a new issue time. This cannot establish when the student last proved their identity.
- The [JWT payload](../packages/types/src/index.ts) lacks a login session ID. The [Fastify guards](../apps/api/src/plugins/auth.ts) verify JWTs and the admin guard checks the token role. The [Prisma schema](../packages/database/prisma/schema.prisma) now includes login sessions and disabled-account state. The guards do not enforce them yet.
- The [web client](../apps/web/lib/auth-client.ts) stores both tokens and a profile snapshot in local storage. The [dashboard](<../apps/web/app/(dashboard)/layout.tsx>) and [landing header](../apps/web/components/landing/landing-header.tsx) clear local state on logout. The [registered routes](../apps/api/src/modules/auth/auth.routes.ts) have no logout operation. Local deletion cannot invalidate an issued credential or an attached viewer.

## Proposed authority and storage

PostgreSQL is the source of truth. Use Prisma transactions and the existing Fastify JWT plugin. Do not rely on process memory, Redis availability or a positive authorization cache for revocation decisions.

| Record | Proposed fields and invariants |
| --- | --- |
| User | Add nullable disabledAt and a monotonically increasing sessionEpoch, initially zero. Disabling and signing out everywhere advance the epoch. Re-enabling never restores sessions. |
| LoginSession | Random ID, user ID, epoch at sign-in, provider, createdAt, authenticatedAt, expiresAt, lastSeenAt, revokedAt and fixed reason code. Expiry is absolute. Allow authenticatedAt to be absent when recent proof is unavailable. Optional coarse device description for display only. |
| RefreshCredential | Unique verifier of an opaque, high-entropy refresh secret, login session ID, generation, issuedAt, expiresAt and consumedAt. Enforce one current credential per session, unique generation per session and unique verifier. Keep consumed verifiers only through session expiry to recognize reuse. Never store the bearer secret. |
| Future handoff | Bind owner, login session ID and epoch alongside the existing application, pause, policy and assignment generation. Do not add browser control information to login tokens. |

Index sessions by owner and creation time, and expired records by expiry. Keep a revocation record until all associated credentials have expired. After expiry, purge refresh records and remove device metadata on a scheduled retention pass. Separate minimal security audit records from credentials. Approve retention before launch. Never record raw tokens, cookies, passwords, provider assertions, full user agents, typed input or viewer frames.

A session is active only when the user exists and is enabled, owner and epoch match, revocation is absent and server time is strictly before expiry. Missing records deny access. Use the primary database for these checks. A database outage returns a retryable service error and denies protected work. It must not be treated as a bad password or permission to skip verification.

## Sign-in, recent proof and requests

1. Validate credentials through the existing sign-in paths. Recheck account state and session epoch under the user lock before issuing a session. Reject a sign-in started against an older epoch if sign-out everywhere or disablement won the race. Never hold a database lock during password verification or an external provider call.
2. Issue an access JWT with the existing subject and a new sid claim. Cap token expiry at the earlier of 15 minutes and the session deadline. Validate token purpose, signature and expiry before querying the owned session. Resolve the current role from the database in both authentication guards. A demoted admin loses access on the next request.
3. Record authenticatedAt from a successful interactive password check or independently verified recent provider authentication bound to the same provider subject. Registration, a refreshed token, an email match, silent Google sign-in and the JWT issue time cannot establish recent proof. If provider freshness cannot be verified, allow ordinary eligible access and keep the viewer unavailable. Never collect an external scholarship password.
4. For viewer reservation and grant issuance require an active session and a proof age of at least zero and strictly less than five minutes. If stale, require a new interactive Scholaris sign-in, replace the requesting browser's old session and restart admission. Never transfer an existing grant to a new login. Refresh and activity preserve authenticatedAt and expiresAt.
5. Revalidate session and ownership inside the transaction that commits a sensitive operation. A request admitted before revocation can otherwise finish afterwards. Previously committed actions remain committed. Do not automatically retry non-idempotent operations after an uncertain response.

## Browser credential handling

Propose a host-only, Secure, HttpOnly, SameSite=Strict refresh cookie on the API host with path / and no Domain attribute. Use a dedicated cookie name, such as __Host-scholaris-refresh. Require an HTTPS same-site web and API deployment for this proposal. If the deployment cannot meet that condition, revisit the transport before enabling it. Use in-memory access tokens per tab and retrieve the current profile from the API. Remove persistent tokens and cached profile data during cutover. No login credential reaches the separate viewer origin.

Replace the [refresh body contract](../apps/api/src/modules/auth/auth.controller.ts) for the migrated web client. Use credentialed fetch, exact trusted dashboard origins, CSRF protection on cookie-authenticated mutations, strict request schemas, no-store responses and log redaction. Reject untrusted or missing browser origins. Exclude the viewer from authenticated dashboard CORS. Review the [current CORS configuration](../apps/api/src/app.ts) and all sign-in callers before changing cookie transport. Any required plugin needs explicit approval.

### Refresh races

- Coordinate one refresh at a time per browser profile across tabs. Serialize cookie-changing login, refresh and logout operations. Broadcast only session-change signals. Never broadcast tokens. A tab awaiting a refresh can obtain its own access token in a subsequent serialized request using the current cookie.
- Resolve the presented verifier, lock the user then session then credential, and recheck all conditions. Consume the current credential and create its successor in one transaction. Only after commit may the server return a new access token and set the successor cookie. A refresh cannot extend the original seven-day deadline.
- If a known consumed credential is presented again, revoke that login session and its viewer, including any successor, and require a new sign-in. Unknown credentials receive a generic denial without revoking unrelated sessions. A lost refresh response or an uncoordinated tab can therefore cause a sign-in prompt. Accept this trade-off for the pilot. Do not retry an uncertain refresh blindly.
- Increment a local sign-out generation before starting logout. Discard late refresh or profile responses from earlier generations. Server revocation remains authoritative even if an in-flight response sets an old cookie. After a 401, retry only a safe read or an explicitly idempotent request once. A 403 or 503 must not trigger refresh loops.

## Proposed HTTP contract

All paths are relative to /api/v1/auth. A device entry represents one browser login. It cannot establish the identity of a physical device. Tabs in the same browser profile share the refresh session.

| Operation | Expected behavior |
| --- | --- |
| POST /register, /login, /google | Establish a new session after successful authentication. Replace the previous session for this browser when switching accounts. Return the access token and safe account data. Set the refresh cookie. |
| POST /refresh | Rotate the refresh credential. Return only an access token and lifetime in the response body. |
| GET /me | Verify the active session before serving account data. |
| GET /sessions | Return only the caller's active session IDs, current-session flag, coarse label, sign-in time, approximate last activity and expiry. Never return refresh material or handoff controls. |
| POST /logout | Revoke the current session even when the access JWT expired, using the owned refresh credential. Reject a mismatch between the expected session ID and any presented credential. Clear the matching cookie and return 204 after durable revocation or confirmed prior termination. |
| DELETE /sessions/:id | Require an active owner and recent proof to revoke another session. Scope the lookup by owner. Treat missing and foreign IDs identically. Clear local state if targeting the current login. |
| POST /logout-all | Revoke every session for the authenticated owner, including this one. Advance epoch and end associated handoffs. Clear the browser cookie. |

Current-session logout must remain available without recent proof. Make repeated logout safe. A request with no valid session evidence can clear local credentials but cannot certify remote revocation. Return a distinct generic unauthenticated outcome in that case. Rate-limit issuance, refresh and session management. Never expose account existence through credential errors.

Use a shared sign-out action in both web entry points. Send logout directly with the refresh cookie and expected session ID, without the automatic refresh wrapper. Immediately hide private data, blank any viewer and notify sibling tabs. If the server cannot confirm logout, display **Signed out locally. Server sign-out is unconfirmed.** Suppress automatic session restoration with a non-secret pending-logout flag and retry revocation when connectivity returns, before refreshing. Do not send a delayed logout against a newer login. Bind the retry to the original session ID and discard it after a deliberate new sign-in. A cleared local flag cannot guarantee revocation on another device.

## Revocation and live handoff

| Event | Scope and outcome |
| --- | --- |
| Current logout, targeted logout or known refresh reuse | Revoke the affected login and every grant and viewer bound to it. Other browser logins stay active. |
| Sign out everywhere, account disablement, password reset or confirmed account compromise | Advance the user epoch and revoke all sessions and handoffs. Block new sign-ins while disabled. Re-enabling requires a new login. |
| Session expiry, account deletion or loss of required authorization | Deny subsequent requests and viewer renewals. Cap outstanding leases at the login deadline. |
| Viewer cancellation or browser failure | End only the handoff. Preserve the Scholaris login and the student's saved answers. |

For account switches involving two owners, lock user rows in stable ID order before session rows. Serialize revocation with refresh, grant redemption and sensitive commits using the same lock order. Update login state, invalidate affected grant generations and record pending stop notifications in one durable transaction. After commit, send idempotent stop messages to the gateway and relay. A retryable delivery record must survive an API crash. Carry only opaque assignment IDs and versions. Never make logout success depend on a browser responding. Report viewer teardown separately and quarantine any unconfirmed sandbox.

The [viewer protocol](VIEWER_TRANSPORT.md) rechecks the exact login at redemption, each renewal, confirmation and final metadata commit. A different active login of the same student cannot take over. A detected stop ends media locally. A silent partition can permit **up to 30 seconds of residual viewer access** under the proposed lease. Renewal cannot extend a revoked generation or revive an ended viewer. A 204 logout response confirms server revocation. It does not certify physical destruction of a sandbox or sign-out at a third-party portal.

Existing signed scholarship approvals have a separate lifecycle. This proposal never generates approval, schedules submission or replays an uncertain click. Before production rollout, separately decide how revocation affects already queued approved submissions. Do not promise that logout cancels an action already sent to a provider.

## Migration and rollback

1. **Simulate first.** Verify the state machine with synthetic identities, fake time and deterministic transaction ordering. No production changes.
2. **Prepare after approval.** Review the Prisma migration, constraints, retention, browser cookie requirements and client compatibility. Add the schema before activating enforcement. Keep viewer issuance off. Test on disposable PostgreSQL with concurrent clients.
3. **Coordinated cutover.** Deploy compatible clients and drain legacy API instances. Require one new sign-in for existing users. Reject legacy access tokens without sid and legacy refresh tokens at the same cutoff. Never infer a trusted session or recent authentication from an old token. Clear obsolete local storage. Notify users in advance and avoid interrupting pending edits.
4. **Observe.** Track aggregate refresh conflicts, authorization latency, logout failures, outstanding stop messages and quarantined sandboxes. Verify sign-out on two devices before any viewer pilot.
5. **Rollback safely.** Disable viewer starts and revoke active assignments. Retain server-side session enforcement and the additive schema. Roll back only to a compatible release. If none exists, suspend protected operations until the issue is corrected. Never re-enable previously revoked or unbound credentials.

## Session acceptance tests

- Two browser logins for one owner and a third for another. Verify single-device logout, cross-tenant denial, logout everywhere, disablement, re-enable and deletion.
- Check five-minute freshness, 15-minute access and seven-day session boundaries exactly. Refresh cannot manufacture fresh proof. Cover absent Google proof and future timestamps.
- Exercise both orders of refresh versus logout, duplicate refresh, lost acknowledgment, old-token reuse and late responses after account switching. No revoked successor can authorize a request.
- Race grant redemption and final metadata commit against revocation. Verify a second login cannot take over. Test delayed stop delivery, lost authority, lease expiry and a rejected late renewal.
- Test stale admin claims, missing sid, expired-access logout, unavailable storage and repeated cancellation. Keep authentication failures distinct from service outages.
- In a later browser integration, verify cookies, CSRF, CORS, offline sign-out and cross-tab behavior. Audit logs for synthetic secret markers before release.

**TASK-042H verified locally.** The [session model](../apps/api/test/support/login-sessions.ts) and [tests](../apps/api/test/login-sessions.test.ts) use synthetic credentials, a fake clock and explicitly ordered operations. A second login cannot start a viewer while the previous viewer is waiting for a stop event. Login expiry also ends a viewer before its lease deadline when applicable.

These tests simulate transaction order and message delivery in memory. The [PostgreSQL rehearsal](LOGIN_SESSION_MIGRATION.md) separately verified concurrent test transactions. Durable stop delivery, browser behavior and deployed authentication still require verification.
