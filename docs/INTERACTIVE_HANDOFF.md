# TASK-042 · Student-controlled portal login

**Proposal for review · 2026-12-21 · Disabled by default**

## Implementation status

### Portal review — 2026-12-28

**Chevening remains manual-only.** The [official access FAQ](https://www.chevening.org/faqs/how-do-i-re-access-my-application-once-i-have-started-it/) describes applicant-specific links and a unique code. The [application guide](https://www.chevening.org/resource-hub/guidance/online-application-system/) describes account recovery, saving progress and final submission. These public instructions do not establish a safe list of read-only requests or permitted remote login operations. No login, live form request or policy registration was performed. Keep personal links and codes out of Scholaris.

Before adding a real provider, review permitted use, authorized test access, exact origins and paths, challenge and redirect behavior, resource dependencies, expected form structure and all actions that can change an application. Record a versioned decision. Unsupported providers retain the direct portal path. Do not infer permission from a provider name, scholarship verification or a successful public page load.

Only the synthetic portal uses the [worker policy](../apps/browser-worker/src/security/handoff-portal-policy.ts). The controller binds the reviewed origin and version to one page. Only the initial form navigation, sequential single-field login and verification posts, and subsequent form reads are supported. The narrow test input alphabet accepts lowercase letters, digits and hyphens. The fixture rejects redirects before delivery and never forwards requests to a network. The policy does not replace DNS, egress or destination checks.

### Pilot implementation

The offline pilot uses a [separate watchdog process](../apps/browser-worker/src/browser/handoff-watchdog.ts) per assignment. It owns Chromium and shares a random loopback Playwright endpoint only over controller IPC. Loss of IPC, a failed authorization renewal, 30 seconds without a heartbeat or the absolute deadline stops the browser. A disconnected assigned pool cannot launch a replacement.

The [test supervisor](../apps/browser-worker/src/browser/supervised-browser.ts) requires a private, same-owner journal directory shared across controller restarts. It creates each assignment directory exclusively. The watchdog records exit only after observing the Chromium process exit. A confirmed read additionally requires a requested shutdown. On single-controller startup, call `recoverAbandoned` before serving requests. Recovery ends abandoned access, never resumes a read and only releases the matching assignment with exit evidence. Retry recovery after a delayed receipt. If the watchdog or journal is lost, keep the slot quarantined. The disposable test removes its journal at teardown. This local proof does not establish production sandbox or process-tree destruction.

Run `pnpm --filter @scholaris/browser-worker exec tsx --test test/pilot-shutdown.ts` with local Chrome or Playwright Chromium. The crash test kills only its own child controller. The missing-heartbeat test waits the full lease.

The [reservation service](../apps/api/src/modules/automation/handoff-reservations.ts) stores a single durable assignment, not portal credentials, frames or input. An unclaimed expired or revoked reservation can be reclaimed on a subsequent request. Once attached, the slot stays occupied until the supervisor acknowledges destruction for that assignment, even if access ends. Process loss requires independent teardown and reconciliation; never infer destruction from elapsed time.

The [pilot routes](../apps/api/src/modules/automation/handoff.routes.ts) are mounted only by the [cookie-session test](../apps/browser-worker/test/cookie-session.ts). Run the [connected flow](AUTH_CUTOVER.md#test-the-connected-flow) after generating Prisma. The separate Chromium viewer connects to a [loopback WSS gateway](VIEWER_TRANSPORT.md). The portal stays offline under an exact synthetic policy. Production transport, sandbox supervision and real portal policies remain pending.

At Frozen, the owner can close without reading or confirm a single read in application review. The API claims the current version before contacting the supervisor. The relay checks the pinned document and exact URL. Only the synthetic required text field named student_name is supported. A successful read is held in memory until browser destruction is acknowledged. Failure to acknowledge destruction keeps the slot unavailable. Cancellation or revocation before the final transaction prevents the field commit. The read is never a submission approval.

Architecture implementation approved on 2026-12-22. The [login session service](../apps/api/src/modules/auth/login-session.service.ts) is connected in [opt-in cookie mode](AUTH_CUTOVER.md). The [admission check](../apps/api/src/modules/automation/handoff-admission.ts) remains internal. Derive identity from verified session-bound claims and supply the reviewed target map from trusted configuration. Never accept either from the student. Run admission inside the reservation transaction, not as a reusable permission. Navigation still requires independent DNS and egress checks.

Start with one disposable browser and one student at a time under the [viewer transport proposal](VIEWER_TRANSPORT.md). Keep the existing manual path for all public deployments. Production access, new dependencies, schema changes affecting existing data and rollout each need separate review.

The student should be able to sign in, complete a verification challenge and let Scholaris read the form layout in **that same browser**. The first version ends immediately after extraction. It cannot generate a filled preview, save a portal draft or submit an application. Students must finish work that requires an authenticated session directly on the portal. No live session survives a restart.

This addresses [specification sections 8.4–8.6](<Scholaris _spec.md>) while preserving the [browser isolation and submission rules](ARCHITECTURE.md). The ordinary [resume endpoint](../apps/api/src/modules/automation/automation.service.ts) still starts a fresh public check. A closed session can never become a live one.

## Student experience

1. On a paused extraction, show **Open scholarship portal** and **Check form again** as today. Offer **Start private browser** only for an eligible portal with capacity. Open it in a dedicated, first-party viewer with no analytics, third-party scripts, session replay or service worker.
2. Show the exact verified HTTPS origin outside the portal image, the time remaining, and **End session**. Explain before connection that Scholaris infrastructure processes live screen images and input temporarily. A remote browser is not equivalent to signing in on a personal device. Offer manual completion without any penalty.
3. The student controls the portal directly. Scholaris never asks for a password or code in its own form, solves a challenge, or sends input to an AI model. Disable clipboard, file transfer, downloads, browser chrome, popups and arbitrary navigation. Keep the end control keyboard-accessible outside the viewer. Offer the direct portal link for assistive technology or unsupported security keys.
4. Once the expected form appears, freeze input. Show **Read form fields** and explain that this reads the layout only. If the student confirms and all checks pass, extract metadata once, close the browser and return to review. If verification persists, end safely and explain how to continue manually.
5. On cancellation, timeout or connection loss, show **Session ended**. Preserve the existing application and saved answers. Never claim the login was restored. A new attempt requires a new explicit start and login.

## Ownership and data flow

| Module | Responsibility | Data it can receive |
| --- | --- | --- |
| Next.js review and isolated viewer | Request access, show trusted origin and countdown, relay bounded input and render transient frames | Opaque session ID, short-lived grant, current frame and status |
| Fastify handoff module | Authenticate owner, check eligibility, serialize transitions, revoke access and commit validated results | Student and application IDs, policy ID, lifecycle state, allowlisted field metadata |
| Dedicated viewer gateway | Validate a single viewer, relay data to its assigned sandbox, enforce limits and stop on revocation | Transient pixels and input, opaque assignment and expiry. No datastore or vault credentials |
| Disposable browser sandbox | Own one ephemeral Chromium process and its private Playwright connection, enforce portal policy, switch from human control to read-only extraction | Portal session in memory, approved origin and route policy. No Scholaris JWT, student profile or document store |
| Existing egress proxy | Validate DNS results and connect to the checked public IP, retaining portal TLS | Public destination and port. No input or decrypted page body |

Use a pre-provisioned, dedicated sandbox with a trusted external supervisor that destroys it after every attempt. Never mount the Docker socket into the web app, gateway or worker. A slot is unavailable until destruction is confirmed. The shared [browser pool](../apps/browser-worker/src/browser/browser-pool.ts) must not expose its control endpoint to a viewer. Keep port 3100, CDP and Playwright private. The viewer receives only encoded frames and sends bounded pointer, key and viewport events. It cannot send scripts, selectors, URLs or browser protocol commands.

The viewer connects over WSS to a separate gateway origin with TLS to the sandbox relay as well. Use authenticated private service connections and short-lived per-assignment credentials. The live channel never traverses BullMQ, Redis pub/sub, application request logs or object storage. Portal WebSockets remain blocked. The gateway and sandbox necessarily see sensitive material in memory. Host compromise remains a risk. Do not claim end-to-end secrecy from Scholaris operators.

## Authorization and proposed interface

Use a dedicated handoff record with a unique live assignment per application and per student, an opaque random ID, owner, source pause ID, sandbox assignment, version, state, expiry and terminal reason code. Keep grants and their one-use redemption state ephemeral. Store no portal secrets. The record is a proposed schema addition and requires approval. Use an in-memory representation in the local proof.

| Proposed operation | Preconditions and result |
| --- | --- |
| POST /api/v1/applications/:id/handoffs | Require recent Scholaris authentication, explicit opt-in and an idempotency key. Check the owned latest paused extraction, zero fields, no approval or submission, verified unchanged scholarship and reviewed portal policy. Atomically reserve one slot or return a conflict. |
| POST /api/v1/handoffs/:id/grant | Recheck owner, assigned browser, expiry and current version. Issue one opaque, single-use connection grant bound to the expected viewer origin and assignment. Never place it in a URL, log or persistent browser storage. |
| GET /api/v1/handoffs/:id | Return owner-only state, trusted origin, expiry and safe reason code. Never return the control endpoint, raw page URL, cookies or a screenshot. |
| POST /api/v1/handoffs/:id/confirm | Require explicit confirmation and expected version. Stop input, drain pending events and revalidate the same document, origin, job and owner. Permit one metadata read. |
| DELETE /api/v1/handoffs/:id | Revoke input and grants first, then destroy the browser. Repeated cancellation is safe. |

Use strict Zod schemas and derive identity from the authenticated request. Deny foreign or missing records uniformly. Protect cookie-authenticated requests against CSRF. Keep the viewer on a separate first-party origin isolated from dashboard storage. Pass the single-use connection grant through an exact-origin, source-checked window message, then detach the opener. No long-lived dashboard token enters the viewer. Check exact Origin at the gateway and redeem the grant atomically in the first message before sending frames. Reject replay, a second viewer, oversized messages, stale sequence numbers and input after control changes. Keep owner status, confirmation and cancellation in the authenticated dashboard. The viewer can always end the session by disconnecting. Authorize dashboard operations independently of the socket. Revoke on logout, ownership change, policy change or loss of the authorization channel.

## Lifecycle and failure handling

| From | Event | To | Required effect |
| --- | --- | --- | --- |
| None | Eligible start | Reserved | Lock the source pause against public retry and cancellation races. |
| Reserved | Authenticated viewer attached | Interactive | Grant one input owner. Start the inactivity clock. |
| Interactive | Allowed application form reached | Frozen | Revoke input, stop frames and clear the viewer before the application can be edited. |
| Frozen | Owner confirms and checks pass | Reading | Keep frames off. Pin document identity and allow one metadata read. |
| Reading | Valid result and sandbox destruction confirmed | Complete | Commit fields once, retire the old pause and move to the existing draft matching path. |
| Any live state | Cancel, expiry, failure, disconnect or revocation | Ended | Revoke access immediately, discard pending results, destroy the sandbox and return to manual action. |
| Complete or Ended | Late event or duplicate result | Unchanged | Reject writes and never recreate the session. |

Use conditional writes on state, owner, application, assignment and version. The first terminal transition wins. A cancelled read cannot commit fields. Keep partial results in bounded memory only. In the success transaction, record a completed extraction for the existing matcher and clear the pause notification. Never overwrite fields created concurrently. If teardown cannot be confirmed, quarantine the slot and alert operations. An independent supervisor must enforce expiry even if the gateway or API dies.

Proposed trial limits are 30 seconds to redeem a grant, two minutes without student input, a warning 30 seconds before inactivity expiry, and ten minutes absolute from reservation. No activity extends the absolute deadline. Send a control heartbeat every 10 seconds and close after three missed heartbeats. A detected socket disconnect closes immediately. Limit one live session per student and one per sandbox. Refuse new starts when full. These are proposed defaults, separate from submission approval.

Keep the application in REQUIRES_MANUAL_ACTION during the live attempt. Do not hold an ordinary BullMQ job open. The [stale job scanner](../apps/api/src/modules/automation/job-recovery.ts) operates on PREPARING and SUBMITTING. It must never restart a login. Public retry, abort, field changes and other application actions must check the same live reservation transactionally. An expired reservation returns to manual action only after revocation. Never restore a cookie jar or reconnect a different user to a previous browser.

## Portal and privacy controls

- **Eligibility.** A VERIFIED rating alone is insufficient. Require a reviewed, versioned policy for the exact HTTPS origin, allowed navigation paths, authentication requests and expected form. Reject unsupported redirects, federated login, unexpected frames or a changed destination. Retain the existing DNS, restricted-address and egress checks on every connection.
- **Prevent submission.** Restrict requests inside the browser before TLS transport. The proxy cannot inspect encrypted paths. Allow only reviewed login or challenge operations and read-only resources. Deny application mutations, autosaves, beacons, uploads, speculative requests and ambiguous endpoints, including shared login and application POST routes. Block service workers, secondary tabs and background networking. If the policy cannot distinguish authentication from application actions, keep the portal manual. No handoff operation may set userApprovedAt, queue SUBMIT_APPLICATION or inherit approval.
- **No capture.** Use an isolated memory-backed profile. Disable password saving, traces, video, crash dumps, disk caching and persistent logs of URLs, headers, bodies, keys and frames. Do not call the [challenge screenshot path](../apps/browser-worker/src/security/handoff-protocol.service.ts) or [worker error capture](../apps/browser-worker/src/queue/automation.worker.ts). No support or administrator viewing. Audit only opaque IDs, policy version, timestamps, transition and fixed reason codes.
- **Minimal extraction.** The [current DOM extractor](../apps/browser-worker/src/detector/dom-extractor.ts) reads default values and page text. Use a separate allowlisted reader for known form controls. Emit only reviewed field identifiers, canonical labels and options from the policy, type and required flag. Reject hidden, password, OTP and unexpected controls. Never export default values, arbitrary page text, HTML, query strings or user-specific option content. Validate again at the API. Discard all results on unexpected navigation or document replacement.
- **Roll back.** Disable new grants and starts, revoke active viewers, destroy assigned sandboxes and retain manual completion. Do not silently convert a live login into an automatic public retry.

## Verification and release gates

| Test | Required evidence |
| --- | --- |
| Synthetic login and second factor | A fake portal sets a temporary cookie. Only the same context reaches the form. No field read occurs before confirmation. A fresh context sees the login page. |
| Cross-student access and races | Foreign access, duplicate grant redemption, concurrent retry, double confirmation and a late result after cancellation never create a second viewer or duplicate write. |
| Credential privacy | Unique synthetic password, code and cookie markers are absent from logs, database, queue, disk, screenshots, telemetry and AI requests after success, error and forced termination. |
| Submission boundary | A fixture counts application writes, including autosave and redirect cases. The count stays zero. No approval or submission job is created. Unsupported routes close the session. |
| Isolation and teardown | Prove private routes remain blocked, the viewer cannot reach control ports, and slot reuse starts with a clean profile after expiry, logout, crash and restart. Verify quarantine on teardown failure. |
| Student experience | Test keyboard-only cancellation, visible origin and expiry warnings, mobile layout, denial messages and the manual alternative. |

## Local verification status

TASK-042A passed 41 [lifecycle tests](../apps/api/test/handoff-lifecycle.test.ts) against a [test-only model](../apps/api/test/support/handoff-model.ts). The fake clock advances deterministically. A single slot, supervisor acknowledgment and a synthetic field identifier stand in for the sandbox, teardown and metadata commit. Each synchronous operation models an atomic transition. Competing calls run in one process. Database locking, transport security, sandbox destruction and credential privacy still require independent evidence.

TASK-042B passed five [Chromium continuity tests](../apps/browser-worker/test/handoff-continuity.test.ts). Playwright intercepted the synthetic portal. An initial login marker alone did not unlock the form. A second step issued a secure, HTTP-only session cookie. Reloading the authenticated form succeeded, while a concurrent fresh context and a new one after closure both received HTTP 401. The confirmed read returned only the allowed field identifier. Decline, cancellation, reload after freeze and an unexpected verification control produced no commit. The test checks page and context closure inside a shared browser process. It does not prove destruction of a dedicated sandbox or security of a remote viewer.

TASK-042C added nine [privacy and write tests](../apps/browser-worker/test/handoff-continuity.test.ts). The [offline portal](../apps/browser-worker/test/handoff-portal.ts) separates a test-only request policy from the simulated provider. Only the expected login and verification steps can post. The policy rejects unsafe requests and intercepts redirects before Chromium receives them. The provider observed zero application writes across autosave, beacon, submission, two redirect destinations and login replay. Revocation occurs before teardown. The test waits for context closure before releasing the slot.

Success, simulated read failure and forced closure checks use unique synthetic password, code, cookie and form-value markers. They inspect Node console calls, returned errors, lifecycle status, committed fields and extracted metadata. Capture guards cover page screenshots, screenshot and preview storage methods, tracing and storage-state export. Video is disabled. These checks exercise a local test model only. They do not audit browser disk caches, production logs, databases, queues, telemetry, AI traffic, a remote viewer or a dedicated sandbox.

TASK-042D passed the [Docker teardown test](../infrastructure/scripts/handoff-sandbox.mjs) using a [test-only Compose override](../infrastructure/scripts/handoff-sandbox.compose.yml). The host stopped one authenticated browser normally and killed another with SIGKILL. It checked the exit status, observed the controller disconnect, removed the container and verified its absence before starting a replacement. Each replacement had a distinct container ID and Playwright control path. Old page handles failed.

The synthetic portal kept prior markers valid. The original sessions received HTTP 200. Both replacements received HTTP 401 and had empty cookie jars, local and session storage, IndexedDB and Cache Storage. Exclusive file creation verified that markers under `/tmp`, `/home/node` and `/dev/shm` did not carry over. These checks establish isolation of the tested state across container replacement on this host. They do not establish secure erasure from host memory or swap, prove revocation at an external portal, or verify a deployed supervisor.

**TASK-042E design.** The [transport and access-control proposal](VIEWER_TRANSPORT.md) defines the one-socket grant, fresh authentication prerequisite, revocation rules and release gates. No viewer is deployed. The proposed next step is a local protocol simulation.
