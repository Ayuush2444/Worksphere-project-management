#!/usr/bin/env bash
set -euo pipefail
umask 077
dir=${1:-backups}
mkdir -p "$dir"
file="$dir/worksphere-$(date -u +%Y%m%dT%H%M%SZ).dump"
trap 'rm -f "$file.partial"' EXIT
docker compose exec -T db pg_dump -U postgres -Fc worksphere > "$file.partial"
test -s "$file.partial"
mv "$file.partial" "$file"
sha256sum "$file" > "$file.sha256"
echo "$file"
