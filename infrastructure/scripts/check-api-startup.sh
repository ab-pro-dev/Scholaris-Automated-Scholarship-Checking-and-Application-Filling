#!/usr/bin/env bash
# Run each image's default command on an isolated network, without publishing ports.
set -euo pipefail
cd "$(dirname "$0")/../.."
if [[ $# != 2 ]]; then
  echo "Usage: $0 ROOT_API_IMAGE APP_API_IMAGE" >&2
  exit 2
fi

network=
pg=
redis=
api=
cleanup() {
  for id in "$api" "$redis" "$pg"; do
    if [[ -n "$id" ]]; then docker rm -fv "$id" >/dev/null || true; fi
  done
  if [[ -n "$network" ]]; then docker network rm "$network" >/dev/null; fi
}
trap cleanup EXIT
network=$(docker network create --internal "scholaris-startup-$(node -p 'crypto.randomUUID()')")
export POSTGRES_PASSWORD=$(node -p 'crypto.randomUUID()')
pg=$(docker run -d --network "$network" --network-alias db --tmpfs /var/lib/postgresql/data \
  -e POSTGRES_PASSWORD postgres:16-alpine)
redis=$(docker run -d --network "$network" --network-alias cache redis:7-alpine)
for attempt in {1..30}; do
  if docker exec "$pg" pg_isready -h 127.0.0.1 -U postgres >/dev/null; then break; fi
  sleep 1
done
for migration in packages/database/prisma/migrations/*/migration.sql; do
  docker exec -i "$pg" psql -Xq -v ON_ERROR_STOP=1 -U postgres < "$migration"
done
schema() {
  # PostgreSQL generates a new psql restriction key on each dump.
  docker exec "$pg" pg_dump -s -U postgres postgres | sed '/^\\restrict/d; /^\\unrestrict/d' | sha256sum
}
baseline=$(schema)
export DATABASE_URL="postgresql://postgres:$POSTGRES_PASSWORD@db:5432/postgres"
export JWT_SECRET=$(node -p 'crypto.randomUUID()')
export JWT_REFRESH_SECRET=$(node -p 'crypto.randomUUID()')
for image in "$@"; do
  api=$(docker run -d --network "$network" -e DATABASE_URL -e REDIS_URL=redis://cache:6379 \
    -e JWT_SECRET -e JWT_REFRESH_SECRET "$image")
  healthy=false
  for attempt in {1..30}; do
    if docker exec "$api" wget -qO- http://127.0.0.1:3001/api/v1/health 2>/dev/null |
        grep -q '"database":"connected"'; then
      healthy=true
      break
    fi
    [[ $(docker inspect -f '{{.State.Running}}' "$api") == true ]] || break
    sleep 1
  done
  if [[ "$healthy" != true ]]; then
    echo "$image did not report a connected database" >&2
    docker logs --tail 30 "$api" >&2
    exit 1
  fi
  docker stop "$api" >/dev/null
  [[ $(schema) == "$baseline" ]] || { echo "$image changed the schema" >&2; exit 1; }
  docker rm -v "$api" >/dev/null
  api=
  echo "$image: connected to disposable PostgreSQL; schema unchanged"
done
