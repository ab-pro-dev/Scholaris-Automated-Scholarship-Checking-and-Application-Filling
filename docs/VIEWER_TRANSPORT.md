# TASK-042E · Live viewer transport and access control

**Design proposal · 2026-12-21 · No live access**

Keep manual portal completion available. A future pilot may attach one student to one disposable browser for **login and read-only field inspection**. The student authorizes the read separately from connecting. Neither action approves filling, saving or submitting an application.

This document refines the [handoff lifecycle](INTERACTIVE_HANDOFF.md) and [project specification, sections 8.4–8.6](<Scholaris _spec.md>). It describes proposed interfaces only. Start with a disconnected protocol simulation. Do not open a listener, issue real grants or change production authentication as part of that test.

## What blocks a live pilot

The offline pilot now exercises the connection binding in [HandoffReservations](../apps/api/src/modules/automation/handoff-reservations.ts). The trusted harness opens a pending connection for the configured origin. Only its generated ID goes into the owner's grant request. The server keeps a digest of the grant, returns the grant with `Cache-Control: no-store` and accepts one attempt through the original connection handle. Closing the handle before redemption invalidates its pending grant. Up to eight pending handles can coexist for 30 seconds each. This limit is for the synthetic harness.

The [test gateway](../apps/browser-worker/test/viewer-gateway.ts) serves a local HTTPS page and TLS 1.3 WebSocket on a random loopback port. It checks the exact host, path and origin, rejects credentials and subprotocols, and binds a pending handle to each socket. Successful attachment returns a binary JPEG. Each subsequent input uses viewport revision 1 and a sequenced relay event. Only one exchange can be outstanding. Freeze clears the image and closes the socket while the owner decides whether to authorize a read. Unexpected disconnects stop the relay.

Run `pnpm --filter @scholaris/browser-worker exec vitest run test/viewer-gateway.test.ts` for transport checks. Run the [connected test](AUTH_CUTOVER.md#test-the-connected-flow) for Chromium and database coverage. The [review page control](../apps/web/components/portal-viewer.tsx) opens the [viewer](../apps/browser-worker/test/viewer.js) on a user gesture. Both windows check the source, exact origin and handshake nonce. The dashboard requests a connection-bound grant and sends it once. The viewer detaches its opener. The dashboard polls the owner status endpoint and returns to the separate read decision on freeze. The navigation rejection case also exercises the lower-level test client. Authenticated links between separate services, production isolation and real portal policies remain pending.

Legacy mode cannot revoke a connected viewer. The [cookie mode](AUTH_CUTOVER.md) supports server logout and the [offline relay](../apps/browser-worker/src/security/handoff-relay.ts) rechecks its durable assignment. The test bridge is not an authenticated production transport. An independent supervisor, secure gateway, portal review and deployment checks remain required.

Before live access, require a server-verifiable login session with a stable session ID, original authentication time and revocation state. As a proposed pilot default, require a fresh Scholaris sign-in within five minutes of reservation and grant issuance. Refresh must preserve the original authentication time. Recheck that the account and login session are active at redemption, renewal and confirmation. Logout, account disablement and forced sign-out must revoke grants and live access on the server. If any check is unavailable, offer manual completion. This requires separate authentication and storage approval.

## Trust boundaries

| Connection | Permitted data | Access rule |
| --- | --- | --- |
| Dashboard to Fastify over HTTPS | Reservation, grant request, owner status, confirmation and cancellation | Authenticated owner only. Check current application, pause, policy, version and login session on the server. |
| Dashboard to isolated viewer window | One connection identifier and one short-lived grant | Exact configured origins and expected window references in both directions. No dashboard tokens or portal credentials. |
| Viewer to dedicated gateway over WSS | Attach, control messages, transient input and encoded frames | One socket per assignment. A socket receives no portal data until redemption succeeds. |
| Gateway to Fastify over mutually authenticated TLS | Redeem, renew, freeze, revoke and acknowledge | Service identity scoped to the current assignment. No direct database, Redis or vault access from the gateway. |
| Gateway to sandbox relay over mutually authenticated TLS | Assigned connection, bounded events and frames | Private per-assignment credentials. A relay accepts only its current assignment and generation. |
| Relay to Chromium inside one sandbox | Local display and constrained input, private automation commands | Never expose CDP, Playwright, arbitrary browser commands or the [shared control port](../apps/browser-worker/src/browser/control.ts) to viewers. |
| Sandbox to provider | Approved portal requests through the existing egress proxy | Retain TLS to the provider, DNS checks and the reviewed browser request policy. Deny application writes independently of viewer controls. |

Use separate first-party origins for dashboard, viewer and gateway. Keep gateway traffic separate from the portal's blocked WebSockets. The browser sandbox has no application datastore, queue or vault credentials. Its trusted supervisor owns destruction. Never mount a Docker socket into the viewer, gateway or sandbox.

TLS protects each connection. The gateway, relay and sandbox can see sensitive input or pixels in memory. Tell students this before connecting. Do not promise secrecy from compromised infrastructure, a compromised student device, browser extensions or screen recordings made outside Scholaris.

## Establishing one connection

1. **Reserve.** The dashboard obtains explicit opt-in and submits an idempotent start for the latest owned paused extraction. Fastify checks the [admission rules](INTERACTIVE_HANDOFF.md#authorization-and-proposed-interface), locks competing application actions and reserves a clean sandbox. A new assignment gets a fresh generation. Never reuse a browser from an ended session.
2. **Open.** The dashboard opens a fixed viewer URL on a direct student gesture. Keep identifiers and credentials out of the URL. If the popup is blocked or the browser cannot preserve the required window references, cancel and offer the direct portal. Use one short-lived handshake per window. Both sides check exact origin, source window, expected message type and a fresh correlation value. Reject unsolicited messages.
3. **Prepare the socket.** The viewer opens a fixed WSS path with a versioned subprotocol. The gateway checks the configured host, path, protocol and exact viewer Origin, rejects missing or null origins, ignores ambient cookies and rejects query parameters. Limit pending connections per client and globally. The gateway sends only a fresh pending connection ID. It registers that ID with Fastify over the private service channel. A pending connection is not a handoff state.
4. **Bind.** The viewer relays the pending ID to its opener. The dashboard requests a grant for this connection and expected handoff version. Fastify verifies the pending ID and gateway identity. Bind the grant to owner, login session, application, pause, handoff, version, policy, sandbox generation, gateway, viewer origin and pending ID. Generate an opaque unpredictable value using a platform generator. Keep only a verifier, binding and expiry in the authoritative reservation record. Clear the verifier on consumption, cancellation or expiry. Do not split consumption and state transition across independent stores. A replacement grant invalidates its predecessor. Never embed the value in a URL, cookie, WebSocket subprotocol or log.
5. **Transfer once.** Return the grant in a no-store response. Send it to the checked viewer window with an exact target origin. Drop references, remove handshake listeners and detach the opener. Never persist it in browser storage. The viewer sends the grant only in its first client message on that socket. No input or media is allowed during attachment.
6. **Redeem atomically.** Fastify checks the entire binding, expiry and current eligibility, consumes the grant and transitions Reserved to Interactive in one authoritative operation. Only one caller can win. A lost acknowledgment after consumption ends the assignment. Never attach a second socket or silently retry a consumed grant. Service restart or loss of authority invalidates unresolved grants. Return a generic denial for foreign, missing, expired and replayed grants.
7. **Enable.** Start frames only after the assigned relay acknowledges the current generation and authorization lease. Display the verified portal origin and remaining time outside the remote image. If either channel closes, revoke both directions. A new viewer requires a new explicit reservation and login.

Grant lifetime is at most 30 seconds and never exceeds the remaining reservation lifetime. Close unused pending sockets after 30 seconds. The gateway must match the real socket identity against the binding. Possession of a copied grant, a claimed user ID or a matching Origin alone is insufficient.

## Proposed message contract

Use strict, versioned schemas. Reject unknown keys and types before forwarding. The gateway assigns the internal generation and control version from the authenticated connection. Never accept a client-selected destination, tenant or assignment. The following limits are starting values for synthetic tests.

| Direction | Message | Validation and effect |
| --- | --- | --- |
| Gateway → viewer | pending | Connection ID only, once before authentication. |
| Viewer → gateway | attach | First client message only. One opaque grant, at most 1 KiB total. |
| Gateway → viewer | state | Phase, trusted HTTPS origin, control version, viewport dimensions, expiry and fixed reason code. No raw page URL or portal error text. |
| Viewer → gateway | input | Interactive only. Require the next sequence number, current control version and viewport revision. Allow bounded pointer coordinates, wheel deltas and individual key actions. No clipboard, arbitrary text injection, files, commands, URLs, scripts or browser shortcuts. |
| Gateway → viewer | frame | Interactive only. Encoded image with current generation, viewport revision and increasing frame number. Reject unknown codecs, oversized images and stale frames. |
| Viewer ↔ gateway | heartbeat, end | Heartbeats prove connectivity only. End is always available to the attached viewer and revokes immediately. |
| Dashboard → Fastify | confirm, cancel | Separate authenticated owner requests. Confirm includes explicit consent and expected Frozen version. A viewer event can never authorize extraction. |

Limit control messages to 4 KiB, input to 120 events per second, and frames to 1280 × 800, 1 MiB encoded and 10 per second. Validate lengths before allocation, enforce decoded dimensions and disable WebSocket compression. Keep at most one unsent frame. Discard stale frames under backpressure and end the session if input cannot be delivered in order. Never spool frames or keystrokes. Reject malformed input, duplicate sequence numbers, viewport mismatch and invalid transitions. Stop on policy violations with a fixed reason code. No raw payloads in exceptions.

The viewer renders pixels only. Disable embedding, third-party assets, analytics, replay, recording, persistent caching and service workers. Restrict script and connection sources to the approved viewer and gateway. Keep a keyboard-accessible End session control outside the remote surface. Clear the canvas on freeze, expiry, disconnect, page hide or navigation. Make manual completion available for screen readers and unsupported login methods. A physical key event can still trigger a portal action. The sandbox must enforce the portal policy even if the viewer is malicious.

## Freeze, revoke and destroy

**Freeze before inspection.** The relay stops input locally when the reviewed form arrives, discards queued events, stops frames and advances the control version. The gateway drops pending frames and acknowledges the freeze. Fastify exposes Frozen only after both acknowledgments. If an in-flight input may still change the form, end the session. A missing acknowledgment, changed top-level document, origin or policy also ends it. Owner confirmation rechecks all bindings, reads one allowlisted metadata result and requires confirmed sandbox destruction before the conditional commit. No default values, cookies, screenshots, page text or typed data leave through the result channel.

**Revocation takes priority.** For logout, cancellation, ownership change, account disablement, deadline or policy revocation, invalidate grants and the generation at the authority first. Push stop to gateway and relay, discard queued input and frames, clear the viewer and destroy the sandbox. On a locally detected disconnect, each endpoint stops immediately without waiting for the authority. Reject late confirmation, renewal or results. Cancellation is idempotent. If success already committed, retain that result and never reopen the session.

**Bound silent failures.** A 10-second control heartbeat renews a lease for at most 30 seconds measured from the start of the renewal request. Discard late or reordered renewals and cap the lease at the absolute deadline. Only a fresh authoritative response can extend it. Both gateway and relay enforce the lease independently with monotonic deadlines. A detected failure stops immediately. A silent network partition can leave up to 30 seconds of residual access, so revocation cannot be guaranteed instantaneous. A timed-out renewal or explicit control-channel loss stops both directions. Warn after 90 seconds without student input, expire at 120 seconds, and enforce ten minutes absolute from reservation. Heartbeats, refreshes and reconnections never reset those deadlines.

**Release only after destruction.** The supervisor independently enforces the hard deadline. It must verify that the previous assignment has stopped and its sandbox is gone. If confirmation fails, quarantine the slot, alert operations and deny replacement. Do not infer destruction from a closed page or socket. Never replay authentication, grant access to a prior browser or turn a disconnect into an automatic public check. Preserve the manual option.

## Privacy and release evidence

Log only opaque correlation IDs, event names, policy version, durations, counters and fixed reason codes. Exclude grants, login tokens, request bodies, cookies, raw URLs, key events, frames and portal errors from application, proxy and infrastructure logs. Disable traces, crash capture, recording and support viewing for this path. Do not route viewer traffic through the existing screenshot, queue, AI or storage modules. Record any teardown failure without including the browser endpoint. Require a retention decision and a synthetic marker audit before a pilot.

| Gate | Evidence required before enabling it |
| --- | --- |
| Local protocol simulation | Fake clock and two owners. Exercise wrong origins, mismatched windows, socket substitution, replay, duplicate redemption, lost acknowledgment, version races, invalid input and late messages. Verify zero media before attach and after freeze or revocation. |
| Authentication integration | A refreshed token cannot manufacture recent sign-in. Logout from another tab, account disablement and revoked refresh sessions terminate access. Verify authority loss, the 30-second partition bound and no recovery after terminal states. |
| Transport prototype | Synthetic-only viewer with a private relay. Demonstrate mutual authentication, bounded memory under slow clients, immediate local stop, no public control endpoint and no marker leakage across logs or telemetry. |
| Sandbox and portal policy | Repeat the [privacy and write checks](../apps/browser-worker/test/handoff-continuity.test.ts) and [destruction checks](../infrastructure/scripts/handoff-sandbox.mjs) on the intended host. Verify unsafe destinations, writes, redirects and ambiguous routes stay blocked. |
| Operational readiness | Exercise the kill switch, destruction quarantine and manual fallback. Review accessibility, origin display, retention, incident response and student disclosure. Require explicit security and deployment approval. |

**Rollback.** Reject new reservations and grants, invalidate pending connections, revoke active generations, destroy assigned browsers and quarantine any unconfirmed slot. Retain the existing manual completion and fresh public check flow.

## Local simulation results

TASK-042F passed 43 [protocol tests](../apps/api/test/viewer-protocol.test.ts) using the [disconnected simulation](../apps/api/test/support/viewer-protocol.ts) and the [lifecycle model](../apps/api/test/support/handoff-model.ts). The tests exercise origin and window binding, one-time redemption on the original socket, missing acknowledgments, pointer sequencing, frame limits, freeze, cancellation, revocation and the 30-second lease. Frozen sessions can renew authorization while the student decides. Renewal cannot restore media or reset inactivity.

The simulation uses object identity for sockets, a synthetic login record, a fake clock, pointer messages and frame headers. It stores no actual frames. It models a single gateway and relay in one process. It does not establish cross-process atomicity, real authentication, encryption, transport performance or independently enforced deadlines on deployed hosts.

## Next decision

Review the [server-side login session and revocation design](LOGIN_SESSIONS.md) and its proposed disconnected tests before implementing any live connection. Schema changes, new dependencies, viewer deployment and real portal access require separate decisions.
