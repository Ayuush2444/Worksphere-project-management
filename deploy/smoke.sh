#!/usr/bin/env bash
set -euo pipefail
base=${BASE_URL:-http://localhost:3000}
curl -fsS "$base/" -o /dev/null
curl -fsS "$base/api/openapi.json" -o /dev/null
code=$(curl -sS -o /dev/null -w '%{http_code}' "$base/api/v1/me")
[[ "$code" == "401" ]]
echo 'Production-style smoke checks passed.'
