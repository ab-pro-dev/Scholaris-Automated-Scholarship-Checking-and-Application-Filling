# TASK-042T · Coordinating authentication across tabs

**Partially implemented · 2026-12-22.** TASK-042W added login revisions and notifications to the web client. TASK-042X coordinates reusable JWT refresh. Serializing every credential change and migrating to rotating cookies remain proposals. This proposal extends the [existing client](../apps/web/lib/auth-client.ts) and the [authentication cutover plan](AUTH_CUTOVER.md). The [server session design](LOGIN_SESSIONS.md) remains responsible for authorization and revocation.

## Baseline before TASK-042W

The client shares a pending refresh within one tab. Other tabs can read the same tokens and profile from local storage. A change in the refresh value invalidates old replies, but a repeated value can hide a new login. The [dashboard](<../apps/web/app/(dashboard)/layout.tsx>) and [landing header](../apps/web/components/landing/landing-header.tsx) clear local credentials independently. There is no server logout yet.

In a local Chrome 157 check, two dashboard tabs in one browser context received simulated 401 responses. Holding refresh responses until both tabs requested one exposed two simultaneous refreshes. In a separate browser capability check, a waiting tab received a Web Lock after the holder closed. Both BroadcastChannel and storage notifications reached the sibling tab. These checks describe the original baseline with simulated HTTP responses.

## TASK-042W · Web login and logout notices

The web client writes a new random, non-secret `scholaris_login_revision` after saving or clearing local credentials. Normal token renewal preserves the revision. The initiating tab dispatches a local event. Other tabs use a fixed `session-changed` BroadcastChannel message and storage events. Focus, visibility and pageshow checks catch missed revisions. Duplicate notices do not trigger repeated actions.

The dashboard rejects new requests from an obsolete login and discards delayed results. On a revision change it clears the mounted account and replaces the page with the dashboard for a replacement login or the login screen after logout. This discards unsaved page state so it cannot carry over to a different account. Landing-page controls update without a page reload.

The production web build was checked with two Chrome tabs and intercepted responses. Both the normal and storage-only paths handled account replacement with identical token values and sign-out. No refresh or protected write occurred. Both tabs must run the updated client and share origin storage. Legacy tabs cannot publish revisions. The revision only signals a change. It cannot revoke server tokens, undo dispatched requests or make multiple storage writes atomic.

## TASK-042X · Shared JWT renewal

The [web client](../apps/web/lib/auth-client.ts) keeps one pending promise per tab and requests the exclusive Web Lock `scholaris.auth` for refresh. After acquiring it, the caller verifies the login revision and original refresh credential. It compares the non-secret `scholaris_refresh_revision` captured before the request with the latest result. A changed success marker lets the caller reuse the stored bearer even when the JWT bytes repeat. A changed failure marker returns a retryable error to existing waiters. A later action can try again. Sign-in and logout discard the marker.

The client allows 12 seconds to acquire the lock and 10 seconds for the refresh request, including body transfer. A timeout or denied lock returns a verification error without stealing the lock. A closed holder can leave a request in flight on the server. After lock release a waiter can refresh again if the same login remains and no result was published. This recovery is specific to the reusable refresh JWT.

Browsers without Web Locks retain per-tab coordination. They may send duplicate refreshes. No path retries a protected write. The lock does not cover sign-in or logout, make local storage atomic or implement cookie rotation.

### Web Lock handoff and storage delivery (2026-12-29)

Chrome can grant a waiting tab the lock before that tab sees the previous holder’s local storage writes. If the refresh revision is unchanged, the reusable JWT client holds the lock while listening for a refresh or login revision change, or a storage clear. It uses a 75 ms fallback timer so an uncontended caller or a waiter behind a closed tab can proceed. It then rechecks the session and reads the result marker from storage. Events only wake the waiter. Their payloads never authorize a request.

An uncontended refresh pays the timer delay. Browser scheduling can delay timers, and storage updates arriving after the fallback may still allow a duplicate request. Cookie sessions and the unlocked fallback do not use this wait.

## TASK-042Y · Run the built-client regression suite

From the repository root, build the current web source and run the [Playwright checks](../apps/browser-worker/test/built-web-auth.ts).

```bash
pnpm --filter @scholaris/web build
pnpm --filter @scholaris/browser-worker run test:web-auth
```

The second command uses the existing production build. Rebuild after changing the client. It uses CHROME_PATH or local Google Chrome when available, otherwise Playwright Chromium. The suite starts Next.js on a random loopback port, uses a separate browser context per scenario and intercepts API requests. No running API or student account is needed. The suite runs separately from ordinary worker tests. The [CI verification job](../.github/workflows/ci.yml) builds the web client and runs this suite on pushes and pull requests targeting main. The browser step has a five-minute timeout. Either failure stops verification.

| Scenario | Expected refresh attempts and outcome |
| --- | --- |
| Simultaneous 401s | One renewal serves both dashboards. |
| Holder closes after dispatch | Two attempts including the interrupted one. The remaining tab recovers. |
| Refresh service returns 503 | One attempt. Both tabs retain the login and offer manual recovery. |
| Lock wait expires | Zero attempts. The waiter offers recovery without stealing the lock. |
| Web Locks unavailable | Two independent attempts. Both dashboards recover. |

All cases reject unexpected API calls and protected writes. The timeout case exercises the actual 12-second wait. These tests cover the built web client with synthetic replies. Server-side behavior is tested separately.

## Recommended coordination

Use one exclusive Web Lock named `scholaris.auth` for all credential changes on the same web origin. Keep the existing in-tab promise so callers in one tab share work. Require a single canonical web origin for the cookie rollout. Different origins, browser profiles, partitioned storage and devices can operate independently. The server must still serialize operations and check ownership.

- **State.** Store one small non-secret coordination record with a format version, random login revision, phase, operation ID and refresh revision. Use a new login revision on every deliberate sign-in, account switch or sign-out, even when token bytes repeat. Change only the refresh revision on successful renewal. For pending server logout retain the original opaque sid separately from the coordination record. Treat it only as a matching hint, never a credential. Never treat this record as identity proof.
- **Signals.** Publish a fixed `session-changed` signal on BroadcastChannel after updating state. Use the storage event for the coordination key as a fallback. Update the initiating tab directly. Receivers re-read the record and ignore duplicate or obsolete notifications. Never include tokens, cookies, profile data, sid or user identifiers in the coordination signal, URLs or logs.
- **Readers.** Capture the login revision before starting each request. Check it again before sending, retrying, caching or displaying a result. Invalidate old callbacks on change, cancel outstanding work where possible, hide account data and clear account-specific caches. Do not carry a previous student's form, approval or pending action into the next account. Check again on startup, focus, visibility restoration and pageshow, including a page restored from browser history.
- **Writers.** Acquire the same lock, re-read shared state and reject work queued under another revision. Publish a pending phase before sending a credential-changing request. Hold the lock through response handling and the final state update. Recheck the operation ID and revision before committing. Release on every exit. Do not acquire the lock recursively or hold it while waiting for the user to complete a prompt.

Local storage writes across keys are separate operations. During the current JWT phase, publish the pending marker first, update the existing credential keys, then publish the completed record last. Do not render or send from a partial snapshot. An invalid or missing record alongside legacy credentials requires a controlled bootstrap under the lock and server verification before reuse. At cookie cutover reject all legacy credentials and require fresh sign-in.

## Operations

| Event | Current reusable JWTs | Proposed rotating HttpOnly cookie |
| --- | --- | --- |
| Two tabs need access | After acquiring the lock, compare refresh revisions. If another tab already renewed this login, read its stored access token. Otherwise perform one refresh and publish the new revision. | Keep access tokens in memory. Recheck whether this tab still needs access. Each waiting tab without a valid token may make its own serialized request using the latest cookie. Never distribute bearer tokens between tabs. |
| Sign-in or account switch | Collect input first. Coordinate the network request and the [login](../apps/web/app/login/page.tsx) and [registration](../apps/web/app/register/page.tsx) save paths, including Google. Invalidate the old revision before replacement. A failed switch leaves private UI hidden until the account is verified again. | Include credentials, trusted Origin and CSRF protection. Bind replacement to the intended prior login. Commit only after the API establishes the new session. Other tabs discard old tokens and verify the new account before displaying it. |
| Sign out | Immediately hide private UI and invalidate callbacks locally. Signal the intent to peers, then under the lock remove only the matching login's credentials and publish signed-out state. Local deletion cannot revoke a JWT already issued. | Persist pending logout for the original sid before waiting. Suppress restoration. Revoke directly without automatic refresh. Confirm server logout only on a matching 204. On outage show the unconfirmed status and retry for that sid before restoration. A later deliberate login supersedes stale retries. |
| Refresh failure | A matching refresh 401 ends that login. Temporary failures preserve credentials and show manual recovery. Share the failed outcome with existing waiters so they do not cause a retry burst. | A lost reply may follow a committed rotation. Block automatic replay and request fresh sign-in unless a future approved server protocol proves it is safe to continue. Known reuse revokes the login. |

For sign-out while another tab holds the lock, record a separate non-secret cancellation intent keyed to the **original** login revision. Check it before and after each operation and at bootstrap. The holder must not restore access for that revision. The next lock holder completes local clearing or matching server logout and retires the intent. A cancellation for a prior login must never clear a newer account.

A confirmed refresh may retry a GET once for the same login. Never automatically retry approval, submission or other writes. A tab closing, an authentication timeout or an uncertain scholarship submission must never trigger another submission.

## Interrupted work and unsupported browsers

| Condition | Recovery |
| --- | --- |
| Holder closes or crashes | After acquiring the lock, inspect the pending record. A lock becoming available does not establish whether a server request committed. For a reusable JWT refresh, verify the unchanged login before a controlled retry. For an uncertain sign-in or cookie rotation, hide private data and require interactive recovery. Resume pending logout only against its original login. |
| Holder is frozen or the network stalls | Bound lock waits and network requests separately. Abort the waiting request and offer manual recovery. Never steal an active lock, elect a replacement based on a timestamp or assume an aborted fetch prevented a server commit. |
| Notifications missing or delayed | Re-read state at each request boundary and on resume. If BroadcastChannel is unavailable, use storage notifications. If both notification paths fail, avoid automatic background renewal and verify before showing private content. Immediate remote UI clearing cannot be guaranteed. |
| Web Locks unavailable | Keep existing per-tab coordination and stale-response checks for the reusable JWT phase. Duplicate refreshes remain possible. For rotating cookies, disable automatic renewal and require a supported browser or separately approved server coordination before enabling that flow. |
| Storage denied, full or malformed | Stop credential-changing work when the pending marker cannot be persisted. Hide private content, retain sign-out access and report unconfirmed remote logout if necessary. Do not silently use an in-memory lock across tabs. |

A stale HTTP response can set or clear a cookie before JavaScript inspects it. Before cookie rollout, test late Set-Cookie delivery across account replacement, expired requests and closed tabs. The server must reject mismatched sid, epoch and revoked credentials. If the resulting cookie cannot be matched to the expected login, suspend restoration and require fresh sign-in. Do not claim that a browser lock solves server revocation.

## Acceptance checks for future implementation

1. Open two same-origin tabs with synthetic identities and hold both GET responses at 401. Current transport must produce one refresh and at most one retry per GET. Cookie transport must show at most one credential-changing request in flight, even if both tabs eventually refresh.
2. Pause refresh, then sign out or replace the account. Deliver success, rejection and network failure late. Check no stale cache write, credential clearing against a new login, protected write or automatic submission. Repeat with identical token values.
3. Close the holder before dispatch, after dispatch and after server commit. Verify the next tab distinguishes incomplete state from a confirmed outcome. Test a frozen holder, timeout and recovery after reopening.
4. Test duplicate and out-of-order signals, missed events, a restored history page, disabled storage, unsupported locks and offline logout. Confirm pending logout survives reload and cannot target another account.
5. Inspect messages and newly introduced storage keys for synthetic secret markers. Verify account separation across browser contexts and device revocation independently. Keep the [single-tab regression suite](../apps/web/test/auth-retry.test.ts) green.

## TASK-042U · Disconnected rehearsal

Run `pnpm --filter @scholaris/web test` to exercise the [two-tab model](../apps/web/test/support/tab-coordination.ts), its [36 scenarios](../apps/web/test/tab-coordination.test.ts) and the existing single-tab tests. Tests explicitly choose the lock holder, dispatch, simulated server commit and reply order. The JWT case shares one renewal. The cookie case allows a second sequential rotation for a tab without an access token.

The model distinguishes a tab closing before dispatch from an ambiguous outcome after dispatch. The latter blocks automatic cookie rotation, including when the server committed before the tab closed. Tests also cover offline logout after reopening, account replacement with identical bearer values, stale notifications, unavailable storage and missing locks.

This rehearsal models state transitions only. It does not exercise actual browser locks, network timing, delayed Set-Cookie processing, persistent storage failures or server-side revocation. Account replacement is modeled as an atomic transition. Real browser integration and interrupted sign-in still need separate verification.

## TASK-042V · Isolated browser rehearsal

Run `pnpm --filter @scholaris/browser-worker exec vitest run test/tab-auth.test.ts` with Chromium available. The [fixture](../apps/browser-worker/test/tab-auth-fixture.ts) uses offline Playwright contexts, intercepted requests and synthetic credentials. The [11 cases](../apps/browser-worker/test/tab-auth.test.ts) run against fixture code separate from the production web client.

- Two simultaneous 401s produced one JWT renewal or two serialized cookie rotations. Each GET retried once. The second rotation presented the first rotation's cookie. Page JavaScript could not read the HttpOnly cookie.
- BroadcastChannel and the storage-event fallback each cleared a sibling's cached profile. Late refresh success, rejection and network failure after logout could not restore access. A delayed profile was discarded across an account switch with identical bearer bytes.
- Closing the holder before dispatch allowed the waiting tab to proceed. Closing after dispatch or after cookie delivery but before publishing completion blocked automatic recovery, including in a newly opened tab.

During development a valid response was discarded when another tab started refreshing. The fixture now distinguishes same-login renewal from account replacement. An intermittent JWT failure also prompted a bounded wait for a final storage marker after acquiring the lock. If the marker remains pending, the fixture stops renewal. The 500 ms bound is a test choice. Its expiry does not prove a server outcome.

The final focused suite passed three consecutive runs locally. These tests do not verify production integration, server revocation, other browser engines or all possible Set-Cookie delivery orders.
