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
if [[ ${1:-} == --config-only ]]; then exit 0; fi
"${compose[@]}" build egress-proxy chromium browser-worker
trap '"${compose[@]}" down --timeout 10' EXIT
"${compose[@]}" up -d --wait --wait-timeout 90 chromium
# Check routes from Chromium itself, independently of Playwright request handlers.
"${compose[@]}" exec -T chromium node --input-type=module -e '
  import assert from "node:assert/strict";
  import { readFileSync } from "node:fs";
  import http from "node:http";
  import { once } from "node:events";
  const routes = readFileSync("/proc/net/route", "utf8").trim().split("\n").slice(1);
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
      if (process.env.PUBLIC_SMOKE === "1") {
        const response = await session.page.goto("https://example.com/");
        assert(response?.ok());
        console.log("Public HTTPS navigation passed.");
      }
    } finally { await session.cleanup(); }
  } finally { await pool.close(); }
'
