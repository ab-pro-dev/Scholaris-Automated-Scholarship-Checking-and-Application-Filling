#!/usr/bin/env bash
# Run only against the throwaway cluster created below, never a configured database.
set -euo pipefail
cd "$(dirname "$0")/.."
tmp=$(mktemp -d "$PWD/.deadline-test.XXXXXXXX")
container=
cleanup() {
  if [[ -n "$container" ]]; then docker rm -fv "$container" >/dev/null; fi
  rm -r -- "$tmp"
}
trap cleanup EXIT
export POSTGRES_PASSWORD
POSTGRES_PASSWORD=$(node -p "require('node:crypto').randomUUID()")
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
export DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:$port/upgrade"
db=upgrade
target=20261230000000_deadline_precision
mkdir "$tmp/migrations"
cp prisma/migrations/migration_lock.toml "$tmp/migrations/"
for path in prisma/migrations/*/; do
  if [[ $(basename "$path") == "$target" ]]; then break; fi
  cp -r "$path" "$tmp/migrations/"
done
# Generate the new client in isolation so existing local clients are unaffected.
sed '/provider = "prisma-client-js"/a\  output = "./client"' prisma/schema.prisma > "$tmp/schema.prisma"
pnpm exec prisma generate --schema "$tmp/schema.prisma"
pnpm exec prisma migrate deploy --schema "$tmp/schema.prisma"
sql <<'SQL'
INSERT INTO scholarships (id,title,"providerName","websiteUrl","updatedAt",deadline)
SELECT gen_random_uuid(), label, 'Fixture', 'https://example.edu', now(), stamp
FROM (VALUES ('missing', NULL::timestamp), ('date', '2027-03-19 00:00:00'),
             ('midnight', '2027-03-19 00:00:00'), ('timed', '2027-03-19 13:00:00.123')) v(label,stamp);
SQL
snapshot() {
  sql -c "SELECT to_jsonb(s) - 'deadlinePrecision' FROM scholarships s ORDER BY id"
}
snapshot > "$tmp/before"
if sed '/^COMMIT;/i SELECT 1/0;' "prisma/migrations/$target/migration.sql" | sql 2>"$tmp/error"; then exit 1; fi
grep -q 'division by zero' "$tmp/error"
[[ $(sql <<'SQL'
SELECT to_regtype('"DeadlinePrecision"') IS NULL AND NOT EXISTS (
  SELECT FROM information_schema.columns WHERE table_name='scholarships' AND column_name='deadlinePrecision'
);
SQL
) == t ]]
snapshot > "$tmp/rollback"
diff -u "$tmp/before" "$tmp/rollback"
echo 'Injected failure rolled back'

for db in upgrade fresh; do
  export DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@127.0.0.1:$port/$db"
  pnpm db:deploy
  pnpm db:deploy
  pnpm db:status
  pnpm db:diff
  if [[ "$db" == upgrade ]]; then
    snapshot > "$tmp/after"
    diff -u "$tmp/before" "$tmp/after"
    [[ $(sql -c 'SELECT count(*) FROM scholarships WHERE "deadlinePrecision" IS NULL') == 4 ]]
  fi
  node test/deadline-constraints.cjs "$tmp/client"
  NODE_ENV=test DEADLINE_READ_INTEGRATION=1 TURNSTILE_SECRET_KEY='' \
    JWT_SECRET="$(node -p "require('node:crypto').randomUUID()")" \
    JWT_REFRESH_SECRET="$(node -p "require('node:crypto').randomUUID()")" \
    pnpm --dir ../../apps/api exec vitest run test/deadline-read-integration.test.ts
  echo "$db passed"
done
