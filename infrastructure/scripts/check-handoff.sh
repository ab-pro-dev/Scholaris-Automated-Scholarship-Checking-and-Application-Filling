#!/usr/bin/env bash
# The connected pilot suites share a Next.js build and two loopback ports.
set -euo pipefail
cd "$(dirname "$0")/../.."

# Each suite selects its own mode. Do not inherit flags from an individual run.
unset HANDOFF_CONCURRENCY HANDOFF_STARTUP HANDOFF_FAILURES HANDOFF_REVOCATION
unset NEXT_PUBLIC_AUTH_SESSION_MODE NEXT_PUBLIC_API_URL

restore_web() {
  local result=$? restore_result=0
  trap - EXIT
  echo "Restoring the default Scholaris web build"
  pnpm --dir apps/web build || restore_result=$?
  if (( restore_result != 0 )); then
    echo "Default web build failed (exit $restore_result)" >&2
    if (( result == 0 )); then result=$restore_result; fi
  fi
  exit "$result"
}
trap restore_web EXIT
trap 'exit 130' INT
trap 'exit 143' TERM

echo "Building the cookie-mode client for the local pilot"
NEXT_PUBLIC_AUTH_SESSION_MODE=cookie NEXT_PUBLIC_API_URL=http://127.0.0.1:49173 \
  pnpm --dir apps/web build
for suite in cookie-session viewer-revocation viewer-failures viewer-startup viewer-concurrency; do
  echo "Running test:$suite"
  pnpm --dir apps/browser-worker run "test:$suite"
done
