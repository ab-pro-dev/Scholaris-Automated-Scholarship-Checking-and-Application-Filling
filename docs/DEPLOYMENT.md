# Scholaris — Production Environment & Deployment Guide

This guide covers building, configuring, and operating **Scholaris** in production using Docker containers, PostgreSQL, Redis, S3-compatible storage, and automated CI checks.

---

## 1. Container Architecture

| Service | Dockerfile | Port | Notes |
| :--- | :--- | :--- | :--- |
| **`api`** | [Dockerfile](file:///home/abpro/Documents/Scholaris/apps/api/Dockerfile) | `3001` | Fastify REST API, runs as non-root `scholaris` user, healthcheck at `/api/v1/health`. |
| **`web`** | Separate frontend deployment | `3000` | Next.js frontend requires build-time `NEXT_PUBLIC_API_URL`. |
| **`browser-worker`** | [Controller target](../apps/browser-worker/Dockerfile) | — | Consumes BullMQ jobs and handles Prisma, vault downloads and screenshot storage. |
| **`egress-proxy`** | [Egress target](../apps/browser-worker/Dockerfile) | Private `3128` | Validates web destinations and connects to the checked IP. No application credentials. |
| **`chromium`** | [Browser target](../apps/browser-worker/Dockerfile) | Private `3100` | Runs the sandboxed Playwright server without application credentials or published ports. |

[Production Compose](../docker-compose.prod.yml) manages the API, worker and supporting services. Deploy the web frontend separately.

---

## 2. Required Production Environment Variables

Generate strong, unique random secrets before deploying:

```bash
openssl rand -base64 48
```

| Variable | Required | Description |
| :--- | :---: | :--- |
| `DATABASE_URL` | Yes | PostgreSQL connection URI with SSL enabled in managed environments (e.g., `?sslmode=require`). |
| `REDIS_URL` | Yes | Authenticated Redis URI (`redis://:PASSWORD@redis:6379`) for BullMQ queues. |
| `JWT_SECRET` | Yes | Minimum 32-character random secret for 15-minute access tokens. |
| `JWT_REFRESH_SECRET` | Yes | Separate 32+ character secret for current refresh JWTs. Server-side rotation is [planned](AUTH_CUTOVER.md). |
| `CORS_ORIGIN` | Yes | Exact public origin of `apps/web` (e.g., `https://scholaris.yourdomain.com`). Do **not** use `*`. |
| `NEXT_PUBLIC_API_URL` | Yes | Public API URL baked into the `apps/web` build and runtime environment. |
| `S3_ENDPOINT` | Yes | Private MinIO or AWS S3/R2 endpoint (`http://minio:9000` or `https://s3.us-east-1.amazonaws.com`). |
| `S3_BUCKET` | Yes | Private bucket name (`scholaris-documents`). Ensure public anonymous read is **disabled**. |
| `S3_ACCESS_KEY` / `S3_SECRET_KEY` | Yes | Least-privilege IAM credentials scoped only to `S3_BUCKET`. |
| `S3_REGION` | Yes | S3 region (e.g., `us-east-1`). |
| `GEMINI_API_KEY` | Recommended | Primary Google Gemini API key for scholarship verification & field matching. |
| `GEMINI_MODEL` | Optional | Gemini model ID. Blank uses the provider default, `gemini-3.5-flash-lite`. |
| `OPENROUTER_API_KEY` | Optional | Fallback LLM provider key if Gemini hits rate limits or downtime. |
| `OPENROUTER_MODEL` | Optional | OpenRouter model ID. Blank uses `meta-llama/llama-3.3-70b-instruct`. Set `openrouter/free` explicitly to use the free router. |
| `AI_RATE_LIMIT_PER_MINUTE` | Optional | Per-user AI request cap per minute (default `20`). |
| `AI_DAILY_TOKEN_LIMIT` | Optional | Daily token threshold per student and separately for all public checks (default `100000`; resets at midnight UTC). |

---

In development, exported variables override `apps/api/.env`. Only the four provider keys and model settings above fall back to the workspace root `.env`. An explicitly empty key disables that provider. Tests and production use injected variables, not the API's development dotenv loader. Production Compose passes both keys and model IDs to the API only. Restart the API after changing settings; recreate the API container for Compose changes. Never expose provider keys through `NEXT_PUBLIC_*`.

AI quotas are in memory per API process. Each student has a separate budget; public checks share one other budget with the same limits and continue without AI when exhausted. Requests reserve a sliding-minute slot and available output capacity before calling the provider. Failures consume a request slot. Actual reported usage replaces the reservation. Prompt tokens can put the last call above the threshold. Restarts reset counters and replicas do not share them; these are not hard billing caps.

Audited costs prefer OpenRouter's reported charge (including zero), then free-route detection or estimated standard rates. See [Gemini pricing](https://aistudio.google.com/docs/pricing#gemini-3.5-flash-lite), [OpenRouter free routing](https://openrouter.ai/openrouter/free) and [Llama 3.3](https://openrouter.ai/meta-llama/llama-3.3-70b-instruct). Estimates for unknown models use a generic rate. Public checks do not write student audit records.

## 3. Database Migrations & First Boot

Both API images start the server without changing the schema. Run migrations once per release from a trusted release runner that can reach PostgreSQL. Use the release checkout with locked dependencies installed. Supply `DATABASE_URL` through the secret manager, confirm the target database and schema, and use a separate migration role. Give the running API and worker only the data permissions they need.

Before a release affecting existing data, obtain explicit approval, review the SQL, verify a restorable backup, and rehearse on a restored copy. Pause incompatible writers during the change. Never use schema push, reset, or automatic data-loss acceptance as a deployment fallback.

### Test the API images locally

With Docker and Node available, run the following from the repository root. The check uses a private network, disposable PostgreSQL and Redis, and the committed SQL migrations. It starts each image without overriding its command, checks database connectivity and compares schema dumps after shutdown. No workspace database URL is used.

```sh
docker build -f Dockerfile -t scholaris-startup:root .
docker build -f apps/api/Dockerfile -t scholaris-startup:api .
bash infrastructure/scripts/check-api-startup.sh scholaris-startup:root scholaris-startup:api
```

### Choose the database's starting state

- **Empty database** — apply the committed migrations below. The first migration, [0_init](../packages/database/prisma/migrations/0_init/migration.sql), creates the initial schema.
- **Existing Prisma migration history** — inspect `pnpm --filter @scholaris/database db:status` and compare the recorded history with the release. Investigate failed, missing or divergent entries before continuing. Do not mark an unrelated history as applied.
- **Existing tables without migration history** — do not execute the initial creation SQL over those tables. Use the release containing only `0_init` to compare the live schema with that baseline. Run `pnpm --filter @scholaris/database db:diff` with read access. Exit code 0 means Prisma found no differences, 2 means drift, and 1 means an error. Stop on any nonzero result. Separately review database objects Prisma cannot compare, including custom triggers and views. Reconcile differences through an approved plan.

Only after verifying an exact baseline match and receiving approval, record the existing baseline once. This writes migration metadata without executing the table creation SQL.

```bash
pnpm --filter @scholaris/database exec prisma migrate resolve --applied 0_init
```

### Apply and verify the release

Use the target release checkout. Run each command only if the previous command succeeded.

```bash
pnpm --filter @scholaris/database db:deploy &&
  pnpm --filter @scholaris/database db:status &&
  pnpm --filter @scholaris/database db:diff
```

Stop the rollout on any failure. Preserve the migration logs, inspect the database and agree on recovery before retrying. An application rollback alone cannot undo schema changes. Add future changes in new reviewed migration directories and keep applied SQL immutable.

## 4. Building & Starting Production Containers

For the bundled database, bring up dependencies first. For a managed database, use the configured external target. The Compose PostgreSQL service has no published port, so run release commands from a runner with access to its private network.

```bash
docker compose -f docker-compose.prod.yml build api browser-worker chromium egress-proxy
docker compose -f docker-compose.prod.yml up -d --wait postgres redis minio
```

Complete section 3 before starting the API and worker. For a private Compose database, the built API image can run Prisma as a separate one-off process. For example, check migration status with the following command using approved release credentials.

```bash
docker compose -f docker-compose.prod.yml run --rm --no-deps -w /app/packages/database api ./node_modules/.bin/prisma migrate status
```

After successful migration and verification, start the application services.

```bash
docker compose -f docker-compose.prod.yml up -d --wait api egress-proxy chromium browser-worker
docker compose -f docker-compose.prod.yml ps
```

Provision the private S3 bucket before enabling previews. Block anonymous object reads and listing. The worker needs write access and the API needs read access under `previews/`. Apply the deployment's student data retention policy to this prefix, including superseded previews. The application does not delete older preview objects automatically.

### Browser and controller checks

Build the controller, browser and proxy targets from the same checkout. The browser target installs the Chromium headless shell selected by the workspace lockfile. The controller and Chromium each have a separate 2 GiB memory limit and two-CPU limit. Chromium uses 1 GiB private shared memory. Deploy the [Chromium seccomp policy](../infrastructure/seccomp/README.md) with the Compose file. Keep the browser non-root with all capabilities dropped. The host must support unprivileged Chromium sandboxing under its container security policy. If the sandbox cannot start, stop the rollout and review host support. Keep the sandbox enabled.

The controller uses HTTP discovery and a Playwright WebSocket over `browser-control`. This link has no application-level authentication or TLS. Keep it on one trusted Docker host with only these two services attached. Never publish port 3100 or route it through the public reverse proxy. Browser page WebSockets remain disabled. The controller has its own bridge for DNS and external managed services.

Chromium joins only the internal `browser-control` and `browser-egress` networks. The host Docker Engine must support isolated bridge gateway mode. Never publish the proxy port. The proxy accepts HTTP on 80/8080 and HTTPS tunnels on 443/8443. It rejects restricted addresses and mixed DNS results and connects to a validated address without a second lookup. TLS terminates at the portal. Only the proxy joins `proxy-outbound`. A public service on an allowed port may still be reachable, so keep private systems off public addresses.

Run the checks below before enabling production jobs. The full check uses a disposable Compose project with fixture credentials. It verifies routes, denied HTTP and CONNECT requests, an in-memory attachment and a screenshot. It starts a disposable PostgreSQL database, stops Chromium during a fixture preview and verifies that the same controller can complete a new preview after restart. The API, Redis and vault stay offline for this check. The production job handler runs directly with in-memory screenshot storage. Set `PUBLIC_SMOKE=1` for an additional HTTPS navigation to example.com without student data.

```bash
bash infrastructure/scripts/check-browser-split.sh --config-only
PUBLIC_SMOKE=1 bash infrastructure/scripts/check-browser-split.sh
```

The final handoff check uses a [test-only override](../infrastructure/scripts/handoff-sandbox.compose.yml) with a read-only root, temporary profile storage and automatic restarts disabled. It destroys only the disposable project's browser containers. Expect clean replacement messages for both graceful and forced shutdown. A missing message or nonzero exit blocks the check. The live viewer remains disabled. Repeat on each target host before relying on its isolation.

The smoke test prints startup logs on failure and removes its disposable resources. For a deployed browser that fails its health check, inspect `docker compose -f docker-compose.prod.yml logs chromium`. Production startup requires a successful connection before consuming jobs. A disconnected client reconnects on the next job. Check uncertain submissions manually before retrying.

### Dedicated handoff sandbox supervision

The [host supervisor](../infrastructure/scripts/handoff-supervisor.mjs) is a Linux host process for a dedicated disposable Compose project. It uses Node 24, util-linux flock and the local Docker CLI on `/var/run/docker.sock`. Docker access is privileged. Keep the journal, command pipe and socket away from the web app, API, browser and worker. Public handoff remains disabled.

Run `node infrastructure/scripts/check-handoff-supervisor.mjs` on a disposable Docker host. The default check uses a networkless Node container and expects one deliberate QUARANTINED result during the conflict test. The [browser split check](../infrastructure/scripts/check-browser-split.sh) exercises the actual Chromium target. Repeat both before rollout.

1. Use a persistent, private directory owned by the supervisor with mode 0700 for each dedicated project. The journal must survive controller and supervisor restarts. Before starting a new container, reconcile any active record. Never replace a quarantined sandbox with Compose.
2. Set HANDOFF_ASSIGNMENT to the trusted reservation UUID and use the [dedicated override](../infrastructure/scripts/handoff-sandbox.compose.yml) with the isolated production topology. Never point this at the ordinary browser pool. Start `node infrastructure/scripts/handoff-supervisor.mjs watch JOURNAL PROJECT ASSIGNMENT FULL_CONTAINER_ID EXPIRY_MS` with a private stdin pipe. Supply the absolute reservation expiry in Unix milliseconds. Wait for READY before allowing access. A launch failure requires reconciliation.
3. The trusted same-host controller writes `renew N` followed by a newline only after successful authorization. N is the monotonic time in milliseconds from `process.hrtime.bigint()` at the start of that check. Renew every ten seconds. The lease lasts at most 30 seconds with a ten-minute absolute cap. Send `stop` for requested shutdown or `revoke` for immediate termination. EOF, invalid input and expiry also trigger termination.
4. Require successful exit and `verify JOURNAL PROJECT ASSIGNMENT` on the same host before releasing a slot. Only the original watch result REMOVED requested is eligible for the separately authorized read transaction. A receipt alone never authorizes a read. Failure, uncertainty or a missing journal keeps the reservation blocked.
5. After a crash, revoke access first. With the old supervisor stopped, use `recover JOURNAL PROJECT ASSIGNMENT` on the same script and verify again. Recovery only targets the original container ID on the recorded Docker engine. Other containers in the same slot block confirmation. Investigate conflicts manually. Never clear the active file to bypass a failure.

The [host controller](../infrastructure/scripts/handoff-controller.mjs) starts the supervisor as its own child. Access to the inherited pipe is the local capability. No listening port, shared bearer token or Docker socket mount is required. The controller runs on the trusted Docker host, outside all application containers.

Call `controlHandoff({ journal, project, assignment, container, expiresAt }, authorize)` with a full container ID and Unix millisecond expiry. Supply a trusted asynchronous authorization function that returns true only when the assignment is still eligible. The controller checks before returning the handle, every ten seconds and before requested destruction. Denials and errors cause revocation. A hung authority cannot extend the supervisor lease.

Use `handle.destroy(assignment)` only after an authorized read. Use `handle.revoke()` for cancellation. Monitor `handle.completed` even when no command is pending. A quarantined result blocks release. On startup after revocation, `recoverHandoff({ journal, project, assignment })` verifies the receipt or completes interrupted removal. A failed call keeps the slot unavailable.

The smoke controller supplies synthetic authorization only. Live deployment still needs the target environment's authenticated authorization provider and reservation reconciliation. No deployed service accepts viewer commands or automatically releases database reservations.

### Reverse Proxy & TLS
Terminate TLS 1.2+ in front of ports `3000` (`web`) and `3001` (`api`) using Nginx, Caddy, or a managed cloud load balancer, forwarding `X-Forwarded-For` and `X-Forwarded-Proto`.

---

## 5. Security & Operational Guardrails

1. **Mandatory Submission Rule**: `SubmissionGuard` and `POST /api/v1/applications/:id/submit` strictly enforce `userApprovedAt != null`. Never disable this invariant in worker overrides.
2. **SSRF Isolation**: Keep Chromium on the two internal networks. Verify the proxy and browser on the deployment host before enabling automation. Before enabling automation, check that each document has an owned vault key under `documents/<userId>/`. Stored URLs are no longer a download fallback.
3. **CI Pipeline**: [ci.yml](file:///home/abpro/Documents/Scholaris/.github/workflows/ci.yml) runs `prisma validate`, `pnpm -r check-types`, `pnpm test` (unit, integration, E2E, and security penetration suites), and API and worker builds on every push/PR to `main`.

### Interrupted automation

The API checks up to 20 stale applications at startup and every 30 seconds after a scan finishes. Workers refresh active jobs every 30 seconds for up to ten minutes. After two minutes without an update, recovery can requeue a missing extraction or preview dispatch under its original ID, or replace an interrupted active job once. Queued work expires after ten minutes. Repeated deferred recoveries warrant checking PostgreSQL, Redis and worker availability.

Never replay an interrupted submission. If recovery returns the application to review, obtain fresh approval. If it requires manual action, check the portal for a receipt or an existing application before considering another attempt.
