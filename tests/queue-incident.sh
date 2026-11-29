#!/usr/bin/env bash
set -euo pipefail
compose=(docker compose -f compose.yaml -f compose.local.yaml)
psql_cmd() {
  "${compose[@]}" exec -T db psql -U postgres -d worksphere -Atq -v ON_ERROR_STOP=1 -c "$1"
}
"${compose[@]}" stop redis
trap '"${compose[@]}" up -d redis' EXIT
psql_cmd "INSERT INTO outbox(org_id,kind,event_key,payload)
  SELECT m.org_id,'notify','queue-incident-evidence',jsonb_build_object('user',m.user_id,'message','Queue recovery test')
  FROM memberships m JOIN users u ON u.id=m.user_id WHERE u.email='sam@orchard.example'
  ON CONFLICT(event_key) DO NOTHING"
[[ "$(psql_cmd "SELECT count(*) FROM notifications WHERE event_key='queue-incident-evidence'")" == 0 ]]
"${compose[@]}" up -d redis
"${compose[@]}" restart worker
for attempt in {1..45}; do
  if [[ "$(psql_cmd "SELECT count(*) FROM notifications WHERE event_key='queue-incident-evidence'")" == 1 ]]; then
    echo 'Redis outage and restart recovered the pending job with one notification.'
    exit 0
  fi
  sleep 1
done
echo 'Queue recovery timed out' >&2
exit 1
