#!/usr/bin/env bash
# Run the real pnpm command against disposable packages with controlled failures.
set -euo pipefail
cd "$(dirname "$0")/../.."
tmp=$(mktemp -d)
trap 'rm -r "$tmp"' EXIT
mkdir -p "$tmp"/{infrastructure/scripts,apps/web,apps/browser-worker}
cp infrastructure/scripts/check-handoff.sh "$tmp/infrastructure/scripts/"
node -p 'JSON.stringify({private: true, scripts: {"test:handoff": require("./package.json").scripts["test:handoff"]}})' > "$tmp/package.json"
cd "$tmp"
cat > apps/web/package.json <<'JSON'
{"scripts":{"build":"bash ../../record.sh build"}}
JSON
node -e '
  const suites = ["cookie-session", "viewer-revocation", "viewer-failures", "viewer-startup", "viewer-concurrency"];
  const scripts = Object.fromEntries(suites.map(name => ["test:" + name, "bash ../../record.sh " + name]));
  console.log(JSON.stringify({scripts}));
' > apps/browser-worker/package.json
cat > record.sh <<'SH'
set -eu
step=$1
if [[ $step == build ]]; then
  if [[ ${NEXT_PUBLIC_AUTH_SESSION_MODE:-} == cookie ]]; then
    [[ $NEXT_PUBLIC_API_URL == http://127.0.0.1:49173 ]]
    step=cookie
  else
    [[ -z ${NEXT_PUBLIC_API_URL:-} ]]
    step=restore
  fi
fi
echo "$step" >> ../../steps
if [[ $step == "$FAIL" ]]; then exit 37; fi
if [[ $step == restore ]]; then exit "$RESTORE"; fi
SH

check() {
  local status=0
  : > steps
  FAIL=$1 RESTORE=$2 pnpm test:handoff > log 2>&1 || status=$?
  if [[ $status != "$3" || $(paste -sd, steps) != "$4" ]]; then
    cat log steps >&2
    echo "Unexpected steps or exit code $status for failure=$1 restore=$2" >&2
    exit 1
  fi
}

all=cookie,cookie-session,viewer-revocation,viewer-failures,viewer-startup,viewer-concurrency,restore
check none 0 0 "$all"
check cookie 0 37 cookie,restore
check viewer-failures 0 37 cookie,cookie-session,viewer-revocation,viewer-failures,restore
check none 42 42 "$all"
check viewer-revocation 42 37 cookie,cookie-session,viewer-revocation,restore
echo "Handoff runner order, cleanup and failure checks passed"
