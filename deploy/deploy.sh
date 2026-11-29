#!/usr/bin/env bash
set -euo pipefail
cd /opt/worksphere
repo=$1
release=$2
export WEB_IMAGE="$repo/web:$release"
export API_IMAGE="$repo/api:$release"
export ANALYTICS_IMAGE="$repo/analytics:$release"
docker compose -f compose.yaml -f compose.deploy.yaml pull
docker compose -f compose.yaml -f compose.deploy.yaml up --no-build -d --wait --wait-timeout 180
docker compose -f compose.yaml -f compose.deploy.yaml ps
