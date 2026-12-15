#!/usr/bin/env bash
# Point the whole stack at one public base URL.
#
#   deploy/all-in-one/scripts/set-frontend-urls.sh \
#     --base-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]:8443"
#
# Updates, in one pass:
#   - apps/{web,admin,space,live}/.env    the VITE_* base URLs
#   - apps/api/.env                       WEB_URL and the other *_BASE_URL values,
#                                         CORS_ALLOWED_ORIGINS (also CSRF) and
#                                         MINIO_ENDPOINT_SSL to match the scheme
#   - .env                                the proxy port that publishes the URL
#
# The path suffixes (/god-mode, /spaces, /live) are left untouched.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

BASE_URL=""
UPDATE_API=1

while [[ $# -gt 0 ]]; do
  case "$1" in
    --base-url) BASE_URL="${2:?--base-url needs a value}"; shift 2 ;;
    --fronts-only) UPDATE_API=0; shift ;;
    -h|--help)
      cat <<'EOF'
Usage: set-frontend-urls.sh --base-url https://host[:port] [--fronts-only]

  --base-url     Public origin of the instance (scheme, host and port)
  --fronts-only  Leave apps/api/.env and the proxy port untouched
EOF
      exit 0
      ;;
    *) die "unknown option: $1" ;;
  esac
done

[[ -n "${BASE_URL}" ]] || die "--base-url is required"
parse_public_url "${BASE_URL}"
BASE="${PUBLIC_ORIGIN}"

for app in web admin space live; do
  env_file="${REPO_ROOT}/apps/${app}/.env"
  [[ -f "${env_file}" ]] || { warn "skipping missing ${env_file#"${REPO_ROOT}"/}"; continue; }
  for key in VITE_API_BASE_URL VITE_WEB_BASE_URL VITE_ADMIN_BASE_URL VITE_SPACE_BASE_URL VITE_LIVE_BASE_URL; do
    grep -q "^${key}=" "${env_file}" || continue
    set_env_var "${env_file}" "${key}" "\"${BASE}\""
  done
  if [[ "${app}" == "live" ]]; then
    for key in WEB_BASE_URL LIVE_BASE_URL; do
      grep -q "^${key}=" "${env_file}" || continue
      set_env_var "${env_file}" "${key}" "\"${BASE}\""
    done
  fi
  log "updated ${env_file#"${REPO_ROOT}"/}"
done

if [[ "${UPDATE_API}" -eq 1 ]]; then
  api_env="${REPO_ROOT}/apps/api/.env"
  if [[ -f "${api_env}" ]]; then
    for key in WEB_URL APP_BASE_URL ADMIN_BASE_URL SPACE_BASE_URL LIVE_BASE_URL; do
      set_env_var "${api_env}" "${key}" "\"${BASE}\""
    done
    # The origin doubles as CSRF_TRUSTED_ORIGINS; it must carry the scheme.
    set_env_var "${api_env}" CORS_ALLOWED_ORIGINS "\"${PUBLIC_ORIGIN}\""
    if [[ "${PUBLIC_SCHEME}" == "https" ]]; then
      set_env_var "${api_env}" MINIO_ENDPOINT_SSL "1"
    else
      set_env_var "${api_env}" MINIO_ENDPOINT_SSL "0"
    fi
    log "updated apps/api/.env (URLs, CORS/CSRF origin, MinIO scheme)"
  else
    warn "missing apps/api/.env; skipped the API URLs"
  fi

  root_env="${REPO_ROOT}/.env"
  if [[ -f "${root_env}" ]]; then
    set_env_var "${root_env}" PLANE_PUBLIC_URL "\"${BASE}\""
    if [[ "${PUBLIC_SCHEME}" == "https" ]]; then
      set_env_var "${root_env}" PLANE_HTTPS_PORT "${PUBLIC_PORT}"
      log "proxy publishes ${PUBLIC_PORT} -> 443"
    else
      set_env_var "${root_env}" PLANE_HTTP_PORT "${PUBLIC_PORT}"
      log "proxy publishes ${PUBLIC_PORT} -> 80"
    fi
  fi
fi

cat <<EOF

URLs now point at ${BASE}

Rebuild the front ends (their URLs are baked at build time) and recreate the
services that read env files:

  docker compose -f docker-compose-allinone.yml build web admin space live
  docker compose -f docker-compose-allinone.yml up -d --no-deps --build --force-recreate \\
    api worker beat-worker web admin space live proxy

Changing the host invalidates existing sessions (cookies are host-only) and any
link already shared with the old address.
EOF
