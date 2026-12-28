# TASK-042O · Authentication cutover plan

**Opt-in implementation · 2026-12-22.** No deployment or shared migration has been performed. Legacy mode remains the default. The implementation map below records the pre-cutover baseline and the full release requirements.

### Test the connected flow

The dashboard and API use 127.0.0.1. The test viewer uses localhost so it cannot receive the API host's login cookie. Only the synthetic test API supplies the viewer origin. The gateway rejects WebSocket upgrades containing cookies.

Install OpenSSL with support for `req -addext`. The viewer test generates a temporary certificate and binds a random HTTPS/WSS port on 127.0.0.1. The test browser trusts that key for its lifetime. No system trust settings change.

From the repository root, run the opt-in checks with Bash, Docker and Chrome or Playwright Chromium installed. Reserve loopback ports 49172 and 49173. Stop any other web build or Next.js process using the same output directory. Each suite starts Next.js, Fastify and disposable PostgreSQL, uses synthetic accounts and blocks other browser destinations.

```sh
pnpm test:handoff
```

The [runner](../infrastructure/scripts/check-handoff.sh) builds the cookie-mode client for the loopback API and runs five suites sequentially because they share ports. It clears inherited suite selectors and public API and session overrides in its own process. It stops on the first failure and attempts the default web build on exit. A failed restore is reported separately. The first failure determines the exit code. If the process is forcibly killed or restoration fails, run `pnpm --dir apps/web build` before using the default client again.

For a quick check of ordering and exit codes, run `bash infrastructure/scripts/check-handoff.test.sh`. This uses disposable packages with controlled failures and does not start the browser or database.

The runner executes `test:cookie-session`, `test:viewer-revocation`, `test:viewer-failures`, `test:viewer-startup` and `test:viewer-concurrency`. The first suite checks cookie sessions, viewer launch and the private form read and decline flows. The revocation suite waits for the first live frame, then tests cross-tab logout, account replacement, account disablement and a simulated relay authorization failure. It delays delivery of the browser exit receipt to check that the reservation stays held.

The failure suite uses keyboard input against an offline portal. It checks incorrect passwords, incorrect and expired codes, and an unsupported expired CAPTCHA screen. After each failure, it checks the direct portal link without following it, then opens a fresh viewer on the same paused application. The previous session cannot be reused. No real credentials, challenges or provider requests are involved.

The startup suite simulates a blocked popup, terminates the loopback socket after grant issuance but before delivery, and drops a successful reservation response. When the creation response is lost, the dashboard sends a single cancellation using the original request ID and pause ID. The suite verifies that it releases the unused slot without a second creation request. It also checks a late creation response, repeated cancellation, a different account, a second login, mismatched identifiers and an attached viewer. When cleanup is blocked too, the suite advances only the unused row’s deadline in disposable PostgreSQL, then verifies expiry through the API and launches a fresh viewer. These tests do not shorten the configured lifetime or reclaim an attached slot.

The concurrency suite holds two independent creation requests from dashboard tabs sharing one login until both are ready. It expects one HTTP 201, one HTTP 409 and exactly one viewer attachment. After the losing tab cancels another attempt, the active viewer must respond to keyboard input. Once the supervisor confirms shutdown and the database records release, the other tab must be able to start a fresh assignment.

### Configuration and limits

- Set `AUTH_SESSION_MODE=cookie` on every API instance and build the matching web client with `NEXT_PUBLIC_AUTH_SESSION_MODE=cookie`. Configure one exact dashboard origin in `CORS_ORIGIN` and the same-site API origin in `NEXT_PUBLIC_API_URL`. Production requires HTTPS and a dedicated strong signing secret. A browser must support Web Locks. Do not mix modes or switch a live deployment without the release checks below.
- Auth POSTs use the exact dashboard Origin and a custom `X-Scholaris-Session: cookie` header. Refresh and logout require the non-secret session ID and the host-only Secure, HttpOnly, Strict cookie. Access tokens and profiles are held in memory. Tabs serialize credential changes; each tab obtains its own bearer. A pending logout blocks restoration until retry or deliberate sign-in.
- The API rechecks session ownership, account status, epoch, expiry, revocation and current role for protected requests. Replacing a browser login revokes its previous session. Google email-only linking is refused in cookie mode. Google sign-in does not grant recent proof.
- Session listing, targeted and global logout UI, revalidation inside all sensitive commit transactions and live viewer integration remain outside this connection step. Verify deployment origins, provider behavior, recovery and the forced sign-in plan before activation.

**Recommendation** — Use one coordinated switch for all API instances and the web client. Require one fresh sign-in. A legacy API instance could accept a revoked token even after a new instance confirms logout. Keep live viewers disabled throughout.

## Implementation map

| Surface | Current behavior | Required change before activation |
| --- | --- | --- |
| [Shared types](../packages/types/src/index.ts) and [validation](../packages/validation/src/index.ts) | AuthTokens requires a refresh token, JWTPayload has no session ID and refreshTokenSchema expects a body credential. | Define the browser response, access purpose and required sid claim together. Reject legacy body credentials at activation. Keep sessionEpoch, verifiers and internal account state out of JSON. |
| [Routes](../apps/api/src/modules/auth/auth.routes.ts), [controller](../apps/api/src/modules/auth/auth.controller.ts) and [service](../apps/api/src/modules/auth/auth.service.ts) | Register, login and Google issue JWT pairs. Refresh verifies a JWT and reloads the user. There is no logout route. | Issue a session and initial verifier atomically. Set the cookie only after commit. Rotate on refresh and commit revocation on known reuse. Implement current, targeted and global logout and owner-scoped listing per the session design. Keep the seven-day absolute deadline across rotation. |
| [API guards](../apps/api/src/plugins/auth.ts), [admin routes](../apps/api/src/modules/admin/admin.routes.ts) and [AI controller](../apps/api/src/modules/ai/ai.controller.ts) | Both guards verify JWTs. Admin checks and downstream role consumers use token claims. | Use one primary-database check for both guards. Validate signature, purpose, expiry, subject, sid, ownership, current epoch, enabled state and revocation. Populate request.user with the current role. Repeat checks under lock before sensitive commits. |
| [Fastify configuration](../apps/api/src/app.ts) and [production Compose](../docker-compose.prod.yml) | CORS allows credentials and can fall back to a wildcard. The API service configures CORS_ORIGIN and both JWT secrets. | Reject missing or wildcard production origins. Match the exact web origin, require CSRF protection on cookie-changing requests including sign-in, redact credentials and return no-store responses. Review proxy forwarding and TLS before enabling cookies. |
| [Web client](../apps/web/lib/auth-client.ts), [login](../apps/web/app/login/page.tsx) and [registration](../apps/web/app/register/page.tsx) | Sign-in saves both tokens and profile data. Refresh reads local storage. After a 401, only GET can retry once. A rejected write discards the matching access token and returns UNAUTHORIZED. | Use credentialed auth requests and per-tab memory for access tokens. Serialize cookie changes across tabs. Retry a safe read once after a successful refresh. Never replay an uncertain mutation. |
| [Dashboard layout](<../apps/web/app/(dashboard)/layout.tsx>), [dashboard page](<../apps/web/app/(dashboard)/dashboard/page.tsx>), [landing header](../apps/web/components/landing/landing-header.tsx) and [hero checker](../apps/web/components/landing/hero-checker.tsx) | These components read cached identity or token presence. Both sign-out actions publish a shared login revision. | Share one bootstrap and sign-out action. Show no private identity until the server confirms it. Clear private caches on account changes, discard late replies and broadcast only session-change signals. |

The [web retry tests](../apps/web/test/auth-retry.test.ts) count fetch calls for approval, submission and other requests. Run them with `pnpm --filter @scholaris/web test`. The guard applies per client call. Separate clicks and server-side deduplication require independent checks.

### Delayed responses before cutover

TASK-042Q checks a tab-local generation and the stored refresh value before applying delayed refresh and profile results or retrying a request. Sign-out and deliberate sign-in advance the local generation. An account change in another tab is detectable when its refresh value changes. A stale profile error can no longer clear the replacement login in the dashboard layout.

TASK-042R shares a pending refresh within one tab when both the login generation and refresh value match. A delayed GET rejection can use an already renewed bearer. Completion of an old request cannot remove a newer login's pending refresh. Each caller still checks the session before sending its request.

TASK-042X coordinates reusable JWT renewal across same-origin tabs with Web Locks. The [cross-tab coordination plan](CROSS_TAB_AUTH.md) describes the current fallback and the different recovery rules needed for rotating cookies. TASK-042W adds a shared random revision for sign-in and logout, so updated tabs can detect a replacement even when the refresh value is identical. When the refresh cookie becomes HttpOnly, replace the storage comparison with explicit cross-tab coordination and server-confirmed session identity.

### Refresh outages before cutover

TASK-042S leaves database errors to the API error handler. A refresh 401 ends the local session. Network failure, a non-401 error or an unusable success response instead rejects every waiting caller with RefreshUnavailableError and preserves stored credentials. The dashboard offers a manual session check or sign-out. Retry verifies the account and never resends a blocked write. This behavior applies to the current reusable refresh JWT. Revisit lost acknowledgments before enabling rotating cookies.

## Decisions required before rollout

1. **Browser transport.** Confirm that the deployed web build's NEXT_PUBLIC_API_URL and the API's CORS_ORIGIN form an HTTPS same-site pair. Review a host-only `__Host-scholaris-refresh` cookie with Secure, HttpOnly, SameSite=Strict, Path=/ and no Domain. Approve the cookie implementation, any new dependency and the CSRF mechanism separately. Require an exact Origin and a validated anti-CSRF header on browser mutations. Exclude the viewer origin. If the deployment is cross-site, stop and revisit transport.
2. **Google identity.** The service currently looks up a Google subject or email. Define account linking and reject conflicting subject matches before launch. An email match or silent sign-in cannot grant recent proof. Verify provider configuration in the actual deployment. The current Compose API environment does not list GOOGLE_CLIENT_ID or TURNSTILE_SECRET_KEY. Do not assume either integration was covered by the local tests.
3. **Data and operations.** Approve shared migration, backup recovery, retention schedule, alert thresholds and the forced sign-in window. Agree who can halt traffic and who verifies recovery. Review database capacity for per-request checks. Keep the current JWT_REFRESH_SECRET until legacy instances have drained and the compatibility review permits retirement.
4. **Pending submissions.** Decide what revocation means for already approved queued work. Inventory queued, in-flight and uncertain submissions before switching. Preserve the [worker submission guard](../apps/browser-worker/src/security/submission-guard.ts). Neither login nor logout authorizes an application. Never replay [approval or submission](../apps/web/lib/applications-client.ts) on refresh, recovery or an ambiguous provider response. Reconcile uncertain actions manually.

## Release sequence and stop conditions

| Stage | Action and evidence required to proceed |
| --- | --- |
| Prepare | Review the [deployment procedure](DEPLOYMENT.md). Record approved revisions, backup restore evidence and a compatible recovery build. Run the full rehearsal and confirm hosted CI. The existing compatibility test exercises the legacy contract. Add separate tests for the new contract before changing its expectations. |
| Expand | After database approval, apply the reviewed migration before deploying regenerated Prisma clients. Verify migration status, zero schema difference, SQL constraints and unchanged existing accounts. Do not backfill trusted sessions. Stop on drift, failed SQL or missing data. |
| Rehearse | On isolated infrastructure run the matrix below using the exact candidate API and web builds. Verify the previous client fails safely against the new API. Confirm a compatible rollback release can read the expanded schema and enforce revocation. |
| Drain | Notify users to save edits and explain the one-time sign-in. Pause new protected work at ingress, reconcile submissions and drain old requests and API instances. Prevent old instances from returning via autoscaling or rollback. Keep the manual portal path available. |
| Switch | While traffic remains restricted, deploy the matching API and web builds. Reject both sid-less access and legacy refresh credentials on every replica. Invalidate cached web shells. Remove only scholaris_access_token, scholaris_refresh_token and scholaris_user on each origin before bootstrap. Preserve theme preferences and drafts. Prompt stale tabs to reload. |
| Verify and reopen | Use synthetic accounts on two devices. Test every replica for legacy rejection and cross-device revocation. Reopen only after the matrix passes. Monitor aggregate sign-in failures, refresh conflicts, authorization latency, database errors, failed logout and overdue cleanup. Stop on any unauthorized access or unexpected replay. |

## Acceptance matrix

| Check | Expected evidence |
| --- | --- |
| Contract and privacy | Register, password login, Google and refresh return no refresh secret in JSON. The browser receives the expected cookie. Inspect headers, claims, storage, logs and traces for synthetic markers. No secrets or cached profiles persist in web storage. |
| Legacy and stale tabs | Old access and refresh fail at the same cutoff. An old tab cannot restore identity or submit work. Reload and sign in once. No automatic conversion of old JWTs. |
| Device isolation | Sign out on A with expired access and a valid matching cookie. Confirm durable revocation before 204. A fails on every replica while B stays active. Global logout denies both. Foreign and missing session targets give equivalent responses. |
| Rotation and freshness | Two tabs serialize refresh. A lost response followed by reuse revokes the successor. Refresh never renews recent proof. Verify the five-minute proof, 15-minute access and seven-day session boundaries. |
| Authorization and outage | Demotion removes admin privileges on the next request. Disabled accounts stay denied after re-enable until fresh login. Invalid credentials yield 401, insufficient permission 403 and unavailable authority 503. Neither 403 nor 503 triggers refresh. |
| Browser safety | Reject missing or untrusted Origin and invalid CSRF evidence. Test account switching during refresh and offline logout. Hide private data immediately, report unconfirmed server logout and retry only for the original sid before restoration. Never clear a newer login on a delayed response. |
| Sensitive work | Race revocation against a protected commit. A revoked session cannot commit afterward. Count outgoing approval and submission requests across failures and retries. No duplicate requests or automatic submission. |

## Recovery

Before enforcement, stop the release and keep the additive schema if the previous build passed compatibility checks. After enforcement, restrict traffic and deploy only a build that still checks sessions and rejects both legacy formats. If none is available, suspend protected operations. Keep revocation records and the viewer block in place. Never use a schema reset or token fallback to restore service.

If database recovery restores an older snapshot, invalidate restored sessions before reopening. Repeat the two-device, role, legacy rejection and submission checks. Record the failing stage, affected revisions, sanitized counts and recovery results. Never attach cookies, JWTs or student records to incident notes.
