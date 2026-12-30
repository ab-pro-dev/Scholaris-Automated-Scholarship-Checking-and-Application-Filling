#!/usr/bin/env bash
# Only the container created here receives writes. Ignore the workspace DATABASE_URL.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d)
container=
cleanup() {
  if [[ -n "$container" ]]; then docker rm -fv "$container" >/dev/null; fi
  rm -rf "$tmp"
}
trap cleanup EXIT
POSTGRES_PASSWORD=$(node -p "require('node:crypto').randomUUID()")
export POSTGRES_PASSWORD
container=$(docker run -d --rm --tmpfs /var/lib/postgresql/data -e POSTGRES_PASSWORD \
  -p 127.0.0.1::5432 postgres:16-alpine)
port=$(docker port "$container" 5432/tcp | sed -n 's/^127\.0\.0\.1://p')
[[ "$port" =~ ^[0-9]+$ ]]
for attempt in {1..60}; do
  if docker exec "$container" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
sql() {
  docker exec -i "$container" psql -XqAt -v ON_ERROR_STOP=1 -U postgres -d "$db" "$@"
}
db=postgres
sql -c 'SHOW server_version'
sql -c 'CREATE DATABASE fresh'
sql -c 'CREATE DATABASE upgrade'
mkdir "$tmp/migrations"
cp prisma/schema.prisma "$tmp/"
cp -r prisma/migrations/{0_init,migration_lock.toml} "$tmp/migrations/"
migration=prisma/migrations/20261221000000_login_sessions/migration.sql
sha256sum prisma/migrations/0_init/migration.sql "$migration"
snapshot() {
  sql <<'SQL'
SELECT to_jsonb(u) - 'disabledAt' - 'sessionEpoch' FROM users u ORDER BY id;
SELECT to_jsonb(p) FROM user_profiles p ORDER BY id;
SELECT to_jsonb(s) - 'deadlinePrecision' FROM scholarships s ORDER BY id;
SELECT to_jsonb(a) FROM applications a ORDER BY id;
SQL
}
for db in fresh upgrade; do
  export DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:$port/$db"
  if [[ "$db" == upgrade ]]; then
    pnpm exec prisma migrate deploy --schema "$tmp/schema.prisma"
    sql <<'SQL'
INSERT INTO users (id,email,"authProvider","googleId",role,"updatedAt") VALUES
  (gen_random_uuid(),'local@example.test','LOCAL',NULL,'STUDENT',now()),
  (gen_random_uuid(),'google@example.test','GOOGLE','synthetic','ADMIN',now());
INSERT INTO user_profiles (id,"userId","firstName","lastName","fullName",nationality,"residenceCountry",city,"updatedAt")
  SELECT gen_random_uuid(),id,'Test','User','Test User','ET','ET','Test',now() FROM users;
INSERT INTO scholarships (id,title,"providerName","websiteUrl","updatedAt")
  VALUES (gen_random_uuid(),'Example','Fixture','https://example.test',now());
INSERT INTO applications (id,"userId","scholarshipId","updatedAt")
  SELECT gen_random_uuid(),u.id,s.id,now() FROM users u CROSS JOIN scholarships s;
SQL
    snapshot > "$tmp/before"
    # Keep a second connection open until the migration reaches its lock timeout.
    mkfifo "$tmp/lock"
    sql < "$tmp/lock" > "$tmp/holder" &
    holder=$!
    exec 3>"$tmp/lock"
    echo "BEGIN; LOCK TABLE users IN ACCESS SHARE MODE;" >&3
    for attempt in {1..50}; do
      locked=$(sql -c "SELECT count(*) FROM pg_locks WHERE relation='users'::regclass AND granted")
      if [[ "$locked" == 1 ]]; then break; fi
      sleep 0.1
    done
    [[ "$locked" == 1 ]]
    if sql < "$migration" 2>"$tmp/error"; then exit 1; fi
    grep -q 'lock timeout' "$tmp/error"
    echo "ROLLBACK;" >&3
    exec 3>&-
    wait "$holder"
    echo 'Lock contention aborted the migration safely'

    # Fault injection in a stream, leaving the committed migration untouched.
    if sed '/^COMMIT;/i SELECT 1/0;' "$migration" | sql 2>"$tmp/error"; then exit 1; fi
    grep -q 'division by zero' "$tmp/error"
    [[ $(sql <<'SQL'
SELECT to_regclass('login_sessions') IS NULL AND to_regclass('refresh_credentials') IS NULL
  AND to_regtype('"SessionRevocationReason"') IS NULL
  AND NOT EXISTS (SELECT FROM information_schema.columns WHERE table_name='users'
    AND column_name IN ('sessionEpoch','disabledAt'));
SQL
    ) == t ]]
    snapshot > "$tmp/after"
    diff -u "$tmp/before" "$tmp/after"
    echo 'Injected failure rolled back'
  fi
  pnpm db:deploy
  pnpm db:deploy
  pnpm db:status
  pnpm db:diff
  [[ $(sql -c 'SELECT count(*) FROM _prisma_migrations WHERE finished_at IS NOT NULL') == $(find prisma/migrations -name migration.sql | wc -l) ]]
  if [[ "$db" == upgrade ]]; then
    snapshot > "$tmp/after"
    diff -u "$tmp/before" "$tmp/after"
    [[ $(sql -c 'SELECT count(*) FROM users WHERE "sessionEpoch"=0 AND "disabledAt" IS NULL') == 2 ]]
  fi
  node <<'JS'
const { PrismaClient } = require('@prisma/client');
const assert = require('node:assert/strict');
const client = new PrismaClient();
async function verify() {
  const users = await client.user.findMany({
    select: { id: true, sessionEpoch: true, disabledAt: true, loginSessions: true },
  });
  assert.equal(users.length, process.env.DATABASE_URL.endsWith('/upgrade') ? 2 : 0);
  for (const user of users) {
    assert.equal(user.sessionEpoch, 0n);
    assert.equal(user.disabledAt, null);
    assert.deepEqual(user.loginSessions, []);
  }
  assert.equal(await client.refreshCredential.count(), 0);
}
verify().finally(() => client.$disconnect());
JS
  sql < test/login-constraints.sql
  echo "$db passed"
done

# Compile outside the workspace so Node 20 can also run the TypeScript fixture.
pnpm exec tsc --strict --skipLibCheck --target ES2022 --module NodeNext --moduleResolution NodeNext \
  --outDir "$tmp" test/login-races.ts test/login-cleanup.ts
NODE_PATH="$PWD/node_modules" node "$tmp/login-cleanup.js"
NODE_PATH="$PWD/node_modules" node "$tmp/login-races.js"

# Exercise the existing HTTP contracts against both installation paths.
for db in fresh upgrade; do
  export DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:$port/$db"
  echo "Testing Fastify authentication on $db"
  NODE_ENV=test AUTH_MIGRATION_INTEGRATION=1 TURNSTILE_SECRET_KEY='' \
    JWT_SECRET="$(node -p "require('node:crypto').randomUUID()")" \
    JWT_REFRESH_SECRET="$(node -p "require('node:crypto').randomUUID()")" \
    pnpm --dir ../../apps/api exec vitest run test/auth-migration-integration.test.ts test/handoff-admission-integration.test.ts
done
