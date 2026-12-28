#!/usr/bin/env bash
# Validate the production topology without using deployment credentials.
set -euo pipefail
cd "$(dirname "$0")/../.."
export POSTGRES_PASSWORD=fixture REDIS_PASSWORD=fixture S3_ACCESS_KEY=fixture S3_SECRET_KEY=fixture
export DATABASE_URL=postgresql://fixture:fixture@postgres:5432/fixture REDIS_URL=redis://redis:6379
export JWT_SECRET=fixture JWT_REFRESH_SECRET=fixture CORS_ORIGIN=https://example.invalid
export S3_ENDPOINT=http://minio:9000 S3_BUCKET=fixture S3_REGION=us-east-1
compose=(docker compose --env-file /dev/null -p "scholaris-browser-check-$$" -f docker-compose.prod.yml)
"${compose[@]}" config --format json | node --input-type=module -e '
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  const { services, networks } = JSON.parse(readFileSync(0, "utf8"));
  const browser = services.chromium;
  const proxy = services["egress-proxy"];
  assert.equal(proxy.build.target, "egress");
  assert.equal(browser.depends_on["egress-proxy"].condition, "service_healthy");
  assert.deepEqual(Object.keys(proxy.networks).sort(), ["browser-egress", "proxy-outbound"]);
  assert(proxy.networks["browser-egress"].aliases.includes("browser-proxy"));
  for (const name of ["browser-control", "browser-egress"]) {
    assert.equal(networks[name].internal, true);
    assert.equal(networks[name].driver_opts["com.docker.network.bridge.gateway_mode_ipv4"], "isolated");
  }
  const worker = services["browser-worker"];
  assert.equal(browser.build.target, "chromium");
  assert(browser.security_opt.includes("seccomp=./infrastructure/seccomp/chromium.json"));
  for (const service of [browser, proxy]) assert(service.security_opt.includes("no-new-privileges:true"));
  assert.equal(worker.build.target, "runner");
  assert.equal(worker.environment.NODE_ENV, "production");
  assert.equal(worker.depends_on.chromium.condition, "service_healthy");
  assert(!networks["proxy-outbound"].internal);
  assert.deepEqual(Object.keys(worker.networks).sort(), ["browser-control", "controller-egress", "scholaris-internal"]);
  for (const service of [browser, proxy]) {
    assert(!service.privileged && !service.network_mode && !service.cap_add);
    assert.deepEqual(service.cap_drop, ["ALL"]);
  }
  assert.deepEqual(Object.keys(browser.networks).sort(), ["browser-control", "browser-egress"]);
  assert(browser.networks["browser-control"].aliases.includes("chromium-control"));
  assert.deepEqual(Object.keys(services).filter(s => Object.hasOwn(services[s].networks, "browser-control")).sort(),
                   ["browser-worker", "chromium"]);
  for (const [name, service] of Object.entries(services)) {
    if (service !== proxy && service !== browser) assert(!Object.hasOwn(service.networks, "browser-egress"));
    if (service !== proxy) assert(!Object.hasOwn(service.networks, "proxy-outbound"));
  }
  for (const field of ["environment", "ports", "volumes", "secrets"]) {
    for (const service of [browser, proxy]) assert.equal(Object.keys(service[field] ?? {}).length, 0);
  }
  for (const service of [browser, worker]) assert.notEqual(service.ipc, "host");
  console.log("Browser split configuration passed.");
'
sandbox=("${compose[@]}" -f infrastructure/scripts/handoff-sandbox.compose.yml)
HANDOFF_ASSIGNMENT=$(node -p 'crypto.randomUUID()') "${sandbox[@]}" config --format json | node --input-type=module -e '
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  const { services: { chromium } } = JSON.parse(readFileSync(0, "utf8"));
  assert.match(chromium.labels["org.scholaris.assignment"], /^[a-f0-9-]{36}$/);
  assert.equal(chromium.restart, "no");
  assert.equal(chromium.read_only, true);
  assert.deepEqual(chromium.tmpfs.map(entry => entry.split(":")[0]).sort(), ["/home/node", "/tmp"]);
  console.log("Dedicated sandbox configuration passed.");
'
if [[ ${1:-} == --config-only ]]; then exit 0; fi
"${compose[@]}" build egress-proxy chromium browser-worker
controller=""
journal=""
cleanup() {
  if (( $? != 0 )); then
    "${compose[@]}" logs --tail=40 chromium egress-proxy >&2 || true
  fi
  if [[ -n ${controller:-} ]]; then docker rm -f "$controller" >/dev/null 2>&1 || true; fi
  "${compose[@]}" down --timeout 10 --rmi local --volumes
  if [[ -n $journal ]]; then
    find "$journal" -maxdepth 1 -type f -delete
    rmdir "$journal"
  fi
}
trap cleanup EXIT
"${compose[@]}" up -d --wait --wait-timeout 90 chromium
# Check routes from Chromium itself, independently of Playwright request handlers.
"${compose[@]}" exec -T chromium node --input-type=module -e '
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  import http from "node:http";
  import { once } from "node:events";
  const routes = readFileSync("/proc/net/route", "utf8").trim().split("\n").slice(1);
  assert.notEqual(process.getuid(), 0);
  assert(routes.length > 0);
  assert(!routes.some(row => row.trim().split(/\s+/)[1] === "00000000"), "unexpected default route");
  for (const key of ["DATABASE_URL", "REDIS_URL", "S3_ACCESS_KEY", "S3_SECRET_KEY"]) {
    assert(!(key in process.env));
  }
  const proxy = { hostname: "browser-proxy", port: 3128, agent: false, signal: AbortSignal.timeout(10000) };
  for (const path of ["http://api:3001/", "http://minio:9000/", "http://127.0.0.1/", "http://169.254.169.254/"]) {
    const req = http.request({ ...proxy, path, method: "HEAD" });
    const response = once(req, "response");
    req.end();
    const [res] = await response;
    res.resume();
    assert.equal(res.statusCode, 403);
  }
  for (const path of ["redis:6379", "postgres:5432", "chromium-control:3100", "10.0.0.1:443"]) {
    const req = http.request({ ...proxy, path, method: "CONNECT" });
    const connected = once(req, "connect");
    req.end();
    const [res, socket] = await connected;
    socket.destroy();
    assert.equal(res.statusCode, 403);
  }
  console.log("Browser routes, credentials and denied proxy requests passed.");
'
"${compose[@]}" run --rm --no-deps -e PUBLIC_SMOKE="${PUBLIC_SMOKE:-0}" browser-worker node --import tsx --input-type=module -e '
  import assert from "node:assert/strict";
  import { BrowserPool } from "./dist/browser/browser-pool.js";
  import { existsSync } from "node:fs";
  for (const path of ["/app/packages/database/.env", "/app/apps/browser-worker/.env"]) {
    assert(!existsSync(path), "Unexpected environment file in worker image");
  }
  const pool = new BrowserPool();
  try {
    const session = await pool.createIsolatedContext();
    try {
      await session.page.setContent("<title>Scholaris fixture</title><input type=file>");
      assert.equal(await session.page.title(), "Scholaris fixture");
      await session.page.locator("input").setInputFiles({
        name: "sample.txt", mimeType: "text/plain", buffer: Buffer.from("fixture")
      });
      assert.equal(await session.page.locator("input").evaluate(el => el.files[0].size), 7);
      assert((await session.page.screenshot()).length > 0);
      console.log("Remote context, in-memory upload and screenshot passed.");
      for (const url of ["http://api:3001/", "http://127.0.0.1/", "http://169.254.169.254/"]) {
        const probe = await session.context.newPage();
        try {
          await assert.rejects(probe.goto(url), /ERR_BLOCKED_BY_CLIENT/);
        } finally { await probe.close(); }
        assert(session.blockedRequests.some(entry => entry.url === url));
      }
      console.log("Browser rejected internal, loopback and metadata navigation.");
      if (process.env.PUBLIC_SMOKE === "1") {
        const response = await session.page.goto("https://example.com/");
        assert(response?.ok());
        console.log("Public HTTPS navigation passed.");
      }
    } finally { await session.cleanup(); }
  } finally { await pool.close(); }
'

# Exercise the production job handler across a real browser outage. Only the
# disposable project database is initialized. No Redis, vault or live portal.
export POSTGRES_USER=fixture POSTGRES_DB=fixture
"${compose[@]}" up -d --wait --wait-timeout 90 postgres
for migration in packages/database/prisma/migrations/*/migration.sql; do
  "${compose[@]}" exec -T postgres psql -q -v ON_ERROR_STOP=1 -U fixture -d fixture < "$migration"
done
controller="scholaris-browser-check-$$-restart"
"${compose[@]}" run -d --no-deps --name "$controller" browser-worker \
  node --import tsx --input-type=module -e "$(cat infrastructure/scripts/browser-restart.mjs)"
wait_for_marker() {
  local deadline=$((SECONDS + 90))
  while (( SECONDS < deadline )); do
    if docker logs "$controller" 2>&1 | grep -Fxq "$1"; then return 0; fi
    if [[ $(docker inspect -f '{{.State.Running}}' "$controller") != true ]]; then break; fi
    sleep 1
  done
  docker logs "$controller" >&2
  return 1
}
wait_for_marker PREVIEW_STARTED
"${compose[@]}" stop chromium
wait_for_marker OFFLINE_CHECK_PASSED
"${compose[@]}" up -d --wait --wait-timeout 90 chromium
docker exec "$controller" touch /tmp/browser-ready
result=$(timeout 90 docker wait "$controller")
docker logs "$controller"
test "$result" = 0

# Unlike the restart check, destroy each handoff sandbox before replacing it.
# Keep the same controller connected so that cleanup cannot mask a stale handle.
docker rm "$controller" >/dev/null
controller="scholaris-browser-check-$$-handoff"
journal=$(mktemp -d)
supervisor=(node infrastructure/scripts/handoff-supervisor.mjs)
start_sandbox() {
  HANDOFF_ASSIGNMENT=$(node -p 'crypto.randomUUID()')
  export HANDOFF_ASSIGNMENT
  "${sandbox[@]}" up -d --no-deps --force-recreate --wait --wait-timeout 90 chromium
  browser_id=$("${sandbox[@]}" ps -q chromium)
  test -n "$browser_id"
  binding=("$journal" "scholaris-browser-check-$$" "$HANDOFF_ASSIGNMENT")
  coproc WATCH { exec node infrastructure/scripts/handoff-smoke-controller.mjs "${binding[@]}" "$browser_id"; }
  monitor=$WATCH_PID
  read -r -t 15 -u "${WATCH[0]}" ready
  test "$ready" = READY
  test "$(docker inspect -f '{{.HostConfig.RestartPolicy.Name}} {{.HostConfig.ReadonlyRootfs}}' "$browser_id")" = "no true"
  test -z "$(docker inspect -f '{{range .Mounts}}{{if ne .Type "tmpfs"}}{{.Type}}{{end}}{{end}}' "$browser_id")"
  docker exec "$browser_id" node -e '
    const fs = require("node:fs");
    for (const dir of ["/tmp", "/home/node", "/dev/shm"]) {
      const file = dir + "/handoff-fixture";
      fs.writeFileSync(file, "synthetic", { flag: "wx" });
    }
  '
}
start_sandbox
"${sandbox[@]}" run -d --no-deps --name "$controller" browser-worker \
  node --import tsx --input-type=module -e "$(cat infrastructure/scripts/handoff-sandbox.mjs)"
for mode in graceful forced; do
  wait_for_marker "AUTHENTICATED_$mode"
  previous_id=$browser_id
  if [[ $mode == graceful ]]; then
    echo stop >&"${WATCH[1]}"
  else
    echo revoke >&"${WATCH[1]}"
  fi
  read -r -t 40 -u "${WATCH[0]}" result
  wait "$monitor"
  if [[ $mode == graceful ]]; then test "$result" = 'REMOVED requested'; else test "$result" = 'REMOVED revoked'; fi
  "${supervisor[@]}" verify "${binding[@]}"
  wait_for_marker "DISCONNECTED_$mode"
  remaining=$(docker ps -aq --no-trunc --filter "id=$previous_id")
  test -z "$remaining"
  start_sandbox
  test "$browser_id" != "$previous_id"
  docker exec "$controller" touch "/tmp/replaced-$mode"
done
result=$(timeout 90 docker wait "$controller")
docker logs "$controller"
test "$result" = 0
echo stop >&"${WATCH[1]}"
read -r -t 40 -u "${WATCH[0]}" result
wait "$monitor"
test "$result" = 'REMOVED requested'
"${supervisor[@]}" verify "${binding[@]}"
