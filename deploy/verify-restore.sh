#!/usr/bin/env bash
set -euo pipefail
file=$1
sha256sum -c "$file.sha256"
verify=worksphere_restore_$(date +%s)
docker compose exec -T db createdb -U postgres "$verify"
trap 'docker compose exec -T db dropdb -U postgres "$verify"' EXIT
docker compose exec -T db pg_restore -U postgres --exit-on-error --no-owner -d "$verify" < "$file"
docker compose exec -T db psql -U postgres -d "$verify" -v ON_ERROR_STOP=1 -c   "SELECT (SELECT count(*) FROM organizations) AS organizations,(SELECT count(*) FROM tasks) AS tasks,(SELECT count(*) FROM activity) AS events;"
