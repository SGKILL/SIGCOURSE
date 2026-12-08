#!/usr/bin/env bash
# Falla si un secreto real quedó versionado en el repo.
set -euo pipefail
cd "$(dirname "$0")/.."

fail=0

if git ls-files --error-unmatch .env >/dev/null 2>&1; then
  echo "secrets-check-repo: FALLO (.env versionado)" >&2
  fail=1
fi

# Claves/JWT con valor real (fuera de .env.example y documentación).
hits=$(git grep -nIE '(eyJ[A-Za-z0-9_-]{10,}\.[A-Za-z0-9_-]{10,}|SUPABASE_(SERVICE_ROLE|ANON)_KEY[[:space:]]*=[[:space:]]*[A-Za-z0-9_-]{20,})' \
  -- ':!.env.example' ':(exclude)*.md' || true)
if [[ -n "$hits" ]]; then
  echo "secrets-check-repo: FALLO (clave con valor en el repo)" >&2
  echo "$hits" >&2
  fail=1
fi

if [[ "$fail" -eq 0 ]]; then
  echo "secrets-check-repo: OK"
fi
exit "$fail"
