#!/usr/bin/env bash
# One-command deploy of the all-in-one stack.
#
#   deploy/all-in-one/scripts/deploy.sh
#
# Without arguments it reuses the URL already configured (PLANE_PUBLIC_URL in
# .env), otherwise it derives one: the host's first global IPv6 if it has one,
# or https://plane.home.arpa. Pass --public-url to be explicit.
#
# It performs every step: env files, API/front-end URLs, CORS/CSRF origin, proxy
# port, certificate (with the IPv6 in the SAN), Docker ip6tables when the URL is
# IPv6, data directories and ownership, compose build/up, migrator wait,
# recreation of the services that read the env files, and an HTTP smoke test.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

PUBLIC_URL=""
HOST=""
IPV6=""
PORT=""
HTTP_PORT_OPTION=""
HTTPS_PORT_OPTION=""
SKIP_ENVS=0
BUILD=1
FORCE_CERTS=0
ENABLE_IP6TABLES=1
RESTART_DOCKER=0
TRUST_CA=0
VERIFY=1
DRY_RUN=0
DATA_DIR_OPTION=""
ANON_RATE_LIMIT_OPTION=""
AUTH_RATE_LIMIT_OPTION=""
ASSET_RATE_LIMIT_OPTION=""
API_KEY_RATE_LIMIT_OPTION=""
STATIC_RATE_LIMIT_OPTION=""
STATIC_RATE_WINDOW_OPTION=""

usage() {
  cat <<'EOF'
Usage: deploy.sh [options]

  --public-url URL     Public origin (DNS or IPv6 literal). Defaults to the saved
                       PLANE_PUBLIC_URL, the host's global IPv6, or plane.home.arpa.
                         --public-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]:8443"
                         --public-url https://plane.example.com
  --port <port>        Port of the public URL when it does not spell one out
                       (used for the scheme in --public-url)
  --http-port <port>   Host port published for HTTP  (compose PLANE_HTTP_PORT)
  --https-port <port>  Host port published for HTTPS (compose PLANE_HTTPS_PORT)
  --ssl-port <port>    Alias for --https-port
  --host <name>        Host name for the certificate when not passing --public-url
  --ipv6 <addr>        IPv6 for the certificate when not passing --public-url
  --data-dir PATH      Host root directory for the data volumes (Postgres, Redis,
                       RabbitMQ, MinIO, Caddy); written to PLANE_DATA_DIR in .env.
                       Relative paths resolve against the repository root.
  --root-path PATH     Alias for --data-dir (also --volumes-path)
  --anon-rate-limit RATE      Anonymous API requests (ANON_RATE_LIMIT), e.g. 300/minute
  --auth-rate-limit RATE      Sign-in/sign-up POSTs (AUTHENTICATION_RATE_LIMIT), e.g. 60/minute
  --asset-rate-limit RATE     Asset downloads (ASSET_RATE_LIMIT), e.g. 30/minute
  --api-key-rate-limit RATE   External API tokens (API_KEY_RATE_LIMIT), e.g. 60/minute
  --static-rate-limit N       Static requests per client IP (STATIC_RATE_LIMIT_EVENTS), e.g. 3000
  --static-rate-window WINDOW Window of the static limit (STATIC_RATE_LIMIT_WINDOW), e.g. 1m
  --force-certs        Regenerate the certificate even if it already exists
  --no-ip6tables       Do not touch /etc/docker/daemon.json
  --restart-docker     Allow restarting Docker when ip6tables must be enabled and
                       other containers are running
  --trust-ca           Also install the certificate in this host's trust store
  --no-verify          Skip the HTTP smoke test
  --no-build           Skip image builds
  --skip-envs          Do not create/refresh the env files
  --dry-run            Print the resolved plan and exit without changing anything
  -h, --help           Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --public-url) PUBLIC_URL="${2:?--public-url needs a value}"; shift 2 ;;
    --port) PORT="${2:?--port needs a value}"; shift 2 ;;
    --http-port) HTTP_PORT_OPTION="${2:?--http-port needs a value}"; shift 2 ;;
    --https-port|--ssl-port) HTTPS_PORT_OPTION="${2:?$1 needs a value}"; shift 2 ;;
    --host) HOST="${2:?--host needs a value}"; shift 2 ;;
    --ipv6) IPV6="${2:?--ipv6 needs a value}"; shift 2 ;;
    --data-dir|--root-path|--volumes-path) DATA_DIR_OPTION="${2:?$1 needs a value}"; shift 2 ;;
    --anon-rate-limit) ANON_RATE_LIMIT_OPTION="${2:?--anon-rate-limit needs a value}"; shift 2 ;;
    --auth-rate-limit) AUTH_RATE_LIMIT_OPTION="${2:?--auth-rate-limit needs a value}"; shift 2 ;;
    --asset-rate-limit) ASSET_RATE_LIMIT_OPTION="${2:?--asset-rate-limit needs a value}"; shift 2 ;;
    --api-key-rate-limit) API_KEY_RATE_LIMIT_OPTION="${2:?--api-key-rate-limit needs a value}"; shift 2 ;;
    --static-rate-limit) STATIC_RATE_LIMIT_OPTION="${2:?--static-rate-limit needs a value}"; shift 2 ;;
    --static-rate-window) STATIC_RATE_WINDOW_OPTION="${2:?--static-rate-window needs a value}"; shift 2 ;;
    --force-certs) FORCE_CERTS=1; shift ;;
    --no-ip6tables) ENABLE_IP6TABLES=0; shift ;;
    --restart-docker) RESTART_DOCKER=1; shift ;;
    --trust-ca) TRUST_CA=1; shift ;;
    --no-verify) VERIFY=0; shift ;;
    --no-build) BUILD=0; shift ;;
    --skip-envs) SKIP_ENVS=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
done

validate_port() {
  local label="$1" value="$2"
  [[ -z "${value}" ]] && return 0
  [[ "${value}" =~ ^[0-9]+$ ]] && (( 10#${value} >= 1 && 10#${value} <= 65535 )) || \
    die "${label} must be a number between 1 and 65535 (got: ${value})"
}
validate_port "--port" "${PORT}"
validate_port "--http-port" "${HTTP_PORT_OPTION}"
validate_port "--https-port/--ssl-port" "${HTTPS_PORT_OPTION}"

validate_drf_rate() {
  local label="$1" value="$2" num period first
  [[ -z "${value}" ]] && return 0
  [[ "${value}" =~ ^[0-9]+/[A-Za-z]+$ ]] || die "${label} must look like 300/minute (got: ${value})"
  num="${value%%/*}"
  period="${value#*/}"
  (( 10#${num} >= 1 )) || die "${label} must start with a positive number (got: ${value})"
  first="${period:0:1}"
  first="${first,,}"
  case "${first}" in
    s|m|h|d) ;;
    *) die "${label} period must be second(s), minute(s), hour(s) or day(s) (got: ${value})" ;;
  esac
}
validate_drf_rate "--anon-rate-limit" "${ANON_RATE_LIMIT_OPTION}"
validate_drf_rate "--auth-rate-limit" "${AUTH_RATE_LIMIT_OPTION}"
validate_drf_rate "--asset-rate-limit" "${ASSET_RATE_LIMIT_OPTION}"
validate_drf_rate "--api-key-rate-limit" "${API_KEY_RATE_LIMIT_OPTION}"

if [[ -n "${STATIC_RATE_LIMIT_OPTION}" ]]; then
  [[ "${STATIC_RATE_LIMIT_OPTION}" =~ ^[0-9]+$ ]] && (( 10#${STATIC_RATE_LIMIT_OPTION} >= 1 )) || \
    die "--static-rate-limit must be a positive integer (got: ${STATIC_RATE_LIMIT_OPTION})"
fi
if [[ -n "${STATIC_RATE_WINDOW_OPTION}" ]]; then
  [[ "${STATIC_RATE_WINDOW_OPTION}" =~ ^[0-9]+(ms|s|m|h)$ ]] || \
    die "--static-rate-window must be a duration like 30s, 1m or 1h (got: ${STATIC_RATE_WINDOW_OPTION})"
fi

if [[ -n "${DATA_DIR_OPTION}" ]]; then
  DATA_DIR_OPTION="$(normalize_path_option "${DATA_DIR_OPTION}")"
  # Exported so data_dir()/gen-certs.sh and docker compose see the same root even
  # before the .env file is written (and without writing in --dry-run).
  export PLANE_DATA_DIR="${DATA_DIR_OPTION}"
fi

require_repo
resolve_docker

compose() {
  "${DOCKER[@]}" compose --project-directory "${REPO_ROOT}" -f "${COMPOSE_FILE}" "$@"
}

# ---- resolve the public URL -------------------------------------------------
if [[ -z "${PUBLIC_URL}" ]]; then
  PUBLIC_URL="$(read_env_var "${REPO_ROOT}/.env" PLANE_PUBLIC_URL || true)"
  if [[ -n "${PUBLIC_URL}" ]]; then
    log "reusing configured public URL: ${PUBLIC_URL}"
  fi
fi

if [[ -z "${PUBLIC_URL}" ]]; then
  DETECTED_IPV6="$(detect_global_ipv6)"
  if [[ -n "${DETECTED_IPV6}" ]]; then
    IPV6="${IPV6:-${DETECTED_IPV6}}"
    PUBLIC_URL="https://[${DETECTED_IPV6}]${PORT:+:${PORT}}"
    log "no public URL configured; using the host IPv6 ${DETECTED_IPV6}"
  else
    PUBLIC_URL="https://plane.home.arpa${PORT:+:${PORT}}"
  fi
fi

parse_public_url "${PUBLIC_URL}"
PUBLIC_URL="${PUBLIC_ORIGIN}"
# The URL port when the URL did not spell one out: --port wins, otherwise the
# port matching the URL scheme (--https-port for https, --http-port for http).
if [[ "${PUBLIC_HAS_PORT}" -eq 0 ]]; then
  URL_PORT="${PORT}"
  if [[ -z "${URL_PORT}" ]]; then
    if [[ "${PUBLIC_SCHEME}" == "https" ]]; then
      URL_PORT="${HTTPS_PORT_OPTION}"
    else
      URL_PORT="${HTTP_PORT_OPTION}"
    fi
  fi
  if [[ -n "${URL_PORT}" ]]; then
    PUBLIC_URL="${PUBLIC_SCHEME}://${PUBLIC_AUTHORITY}:${URL_PORT}"
    parse_public_url "${PUBLIC_URL}"
  fi
fi
# Refuse a URL whose port contradicts the port flag for its scheme.
if [[ "${PUBLIC_HAS_PORT}" -eq 1 ]]; then
  if [[ "${PUBLIC_SCHEME}" == "https" && -n "${HTTPS_PORT_OPTION}" && "${HTTPS_PORT_OPTION}" != "${PUBLIC_PORT}" ]]; then
    die "--public-url uses https port ${PUBLIC_PORT} but --https-port/--ssl-port is ${HTTPS_PORT_OPTION}"
  fi
  if [[ "${PUBLIC_SCHEME}" == "http" && -n "${HTTP_PORT_OPTION}" && "${HTTP_PORT_OPTION}" != "${PUBLIC_PORT}" ]]; then
    die "--public-url uses http port ${PUBLIC_PORT} but --http-port is ${HTTP_PORT_OPTION}"
  fi
fi
if [[ -n "${PUBLIC_IPV6}" ]]; then
  IPV6="${IPV6:-${PUBLIC_IPV6}}"
elif [[ -z "${HOST}" ]]; then
  HOST="${PUBLIC_HOST}"
fi

log "public URL: ${PUBLIC_URL}"

if [[ "${DRY_RUN}" -eq 1 ]]; then
  DATA="$(data_dir)"
  CERT="${DATA}/caddy/custom-certs/plane.crt"
  log "data dir:   ${DATA}"
  log "certificate: ${CERT}"
  build_flag=""; [[ "${BUILD}" -eq 1 ]] && build_flag=" --build"
  env_action="render/refresh"; [[ "${SKIP_ENVS}" -eq 1 ]] && env_action="keep"
  verify_action="yes"; [[ "${VERIFY}" -eq 0 ]] && verify_action="no"
  http_port="${HTTP_PORT_OPTION:-$(read_env_var "${REPO_ROOT}/.env" PLANE_HTTP_PORT)}"
  https_port="${HTTPS_PORT_OPTION:-$(read_env_var "${REPO_ROOT}/.env" PLANE_HTTPS_PORT)}"
  if [[ -z "${HTTP_PORT_OPTION}" && "${PUBLIC_SCHEME}" == "http" ]]; then http_port="${PUBLIC_PORT}"; fi
  if [[ -z "${HTTPS_PORT_OPTION}" && "${PUBLIC_SCHEME}" == "https" ]]; then https_port="${PUBLIC_PORT}"; fi
  anon_rate="${ANON_RATE_LIMIT_OPTION:-$(read_env_var "${REPO_ROOT}/apps/api/.env" ANON_RATE_LIMIT)}"
  auth_rate="${AUTH_RATE_LIMIT_OPTION:-$(read_env_var "${REPO_ROOT}/apps/api/.env" AUTHENTICATION_RATE_LIMIT)}"
  asset_rate="${ASSET_RATE_LIMIT_OPTION:-$(read_env_var "${REPO_ROOT}/apps/api/.env" ASSET_RATE_LIMIT)}"
  api_key_rate="${API_KEY_RATE_LIMIT_OPTION:-$(read_env_var "${REPO_ROOT}/apps/api/.env" API_KEY_RATE_LIMIT)}"
  static_events="${STATIC_RATE_LIMIT_OPTION:-$(read_env_var "${REPO_ROOT}/.env" STATIC_RATE_LIMIT_EVENTS)}"
  static_window="${STATIC_RATE_WINDOW_OPTION:-$(read_env_var "${REPO_ROOT}/.env" STATIC_RATE_LIMIT_WINDOW)}"
  cat <<EOF

Plan:
  1. env files:               ${env_action} (${REPO_ROOT}/{.env,apps/*/.env})
  2. URLs/CORS/port:          ${PUBLIC_ORIGIN} (proxy ports http=${http_port:-80} https=${https_port:-443})
  3. certificate:             host=${HOST:-<default>} ipv6=${IPV6:-<none>} force=$([[ "${FORCE_CERTS}" -eq 1 ]] && echo yes || echo no)
  4. data dirs:               ${DATA}/{redis,mq,minio,pgdata,caddy}
  5. compose:                 up -d${build_flag}
  6. migrator + recreate:     api worker beat-worker web admin space live proxy
  7. smoke test:              ${verify_action}
  8. rate limits:             api anon=${anon_rate:-default} auth=${auth_rate:-default} asset=${asset_rate:-default} api_key=${api_key_rate:-default}; static=${static_events:-default}/${static_window:-default}
EOF
  exit 0
fi

# ---- env files --------------------------------------------------------------
if [[ "${SKIP_ENVS}" -eq 0 ]]; then
  env_args=()
  [[ -n "${HOST}" ]] && env_args+=(--host "${HOST}")
  [[ -n "${IPV6}" ]] && env_args+=(--ipv6 "${IPV6}")
  [[ -n "${DATA_DIR_OPTION}" ]] && env_args+=(--data-dir "${DATA_DIR_OPTION}")
  "${SCRIPT_DIR}/gen-envs.sh" "${env_args[@]}"
fi

[[ -f "${REPO_ROOT}/.env" ]] || die "missing ${REPO_ROOT}/.env; run gen-envs.sh first"
[[ -f "${REPO_ROOT}/apps/api/.env" ]] || die "missing apps/api/.env; run gen-envs.sh first"

# Persist the requested volume root so Compose and later runs keep using it even
# when the env files already existed and gen-envs.sh did not rewrite them.
if [[ -n "${DATA_DIR_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/.env" PLANE_DATA_DIR "${DATA_DIR_OPTION}"
  log "data volumes root: ${DATA_DIR_OPTION} (PLANE_DATA_DIR in .env)"
fi

# Resolved after the env files exist: PLANE_DATA_DIR lives in the root .env that
# gen-envs.sh may have just created.
DATA="$(data_dir)"
CERT="${DATA}/caddy/custom-certs/plane.crt"
log "data dir:   ${DATA}"
log "certificate: ${CERT}"

# ---- one origin for API and front ends -------------------------------------
"${SCRIPT_DIR}/set-frontend-urls.sh" --base-url "${PUBLIC_URL}"

# Publish the requested ports on the proxy (set-frontend-urls already wrote the
# one tied to the URL scheme; explicit flags override both listeners).
if [[ -n "${HTTP_PORT_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/.env" PLANE_HTTP_PORT "${HTTP_PORT_OPTION}"
fi
if [[ -n "${HTTPS_PORT_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/.env" PLANE_HTTPS_PORT "${HTTPS_PORT_OPTION}"
fi
log "proxy ports: http=$(read_env_var "${REPO_ROOT}/.env" PLANE_HTTP_PORT), https=$(read_env_var "${REPO_ROOT}/.env" PLANE_HTTPS_PORT)"

# ---- rate limits ------------------------------------------------------------
if [[ -n "${ANON_RATE_LIMIT_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/apps/api/.env" ANON_RATE_LIMIT "${ANON_RATE_LIMIT_OPTION}"
fi
if [[ -n "${AUTH_RATE_LIMIT_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/apps/api/.env" AUTHENTICATION_RATE_LIMIT "${AUTH_RATE_LIMIT_OPTION}"
fi
if [[ -n "${ASSET_RATE_LIMIT_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/apps/api/.env" ASSET_RATE_LIMIT "${ASSET_RATE_LIMIT_OPTION}"
fi
if [[ -n "${API_KEY_RATE_LIMIT_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/apps/api/.env" API_KEY_RATE_LIMIT "${API_KEY_RATE_LIMIT_OPTION}"
fi
if [[ -n "${STATIC_RATE_LIMIT_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/.env" STATIC_RATE_LIMIT_EVENTS "${STATIC_RATE_LIMIT_OPTION}"
fi
if [[ -n "${STATIC_RATE_WINDOW_OPTION}" ]]; then
  set_env_var "${REPO_ROOT}/.env" STATIC_RATE_LIMIT_WINDOW "${STATIC_RATE_WINDOW_OPTION}"
fi
if [[ -n "${ANON_RATE_LIMIT_OPTION}${AUTH_RATE_LIMIT_OPTION}${ASSET_RATE_LIMIT_OPTION}${API_KEY_RATE_LIMIT_OPTION}${STATIC_RATE_LIMIT_OPTION}${STATIC_RATE_WINDOW_OPTION}" ]]; then
  log "rate limits: api anon=$(read_env_var "${REPO_ROOT}/apps/api/.env" ANON_RATE_LIMIT), auth=$(read_env_var "${REPO_ROOT}/apps/api/.env" AUTHENTICATION_RATE_LIMIT), asset=$(read_env_var "${REPO_ROOT}/apps/api/.env" ASSET_RATE_LIMIT), api_key=$(read_env_var "${REPO_ROOT}/apps/api/.env" API_KEY_RATE_LIMIT); static=$(read_env_var "${REPO_ROOT}/.env" STATIC_RATE_LIMIT_EVENTS)/$(read_env_var "${REPO_ROOT}/.env" STATIC_RATE_LIMIT_WINDOW)"
fi

# ---- docker ip6tables when the URL is IPv6 ---------------------------------
ip6tables_enabled() {
  python3 - <<'PY'
import json, os
path = "/etc/docker/daemon.json"
try:
    with open(path, encoding="utf-8") as handle:
        data = json.load(handle)
except (FileNotFoundError, json.JSONDecodeError):
    raise SystemExit(1)
raise SystemExit(0 if data.get("ip6tables") is True else 1)
PY
}

if [[ -n "${PUBLIC_IPV6}" ]]; then
  if [[ "${ENABLE_IP6TABLES}" -eq 0 ]]; then
    warn "IPv6 URL but --no-ip6tables was given; make sure Docker already has ip6tables enabled"
  else
    require_cmd python3
    if ip6tables_enabled; then
      log "docker ip6tables already enabled"
    else
      log "enabling docker ip6tables"
      running="$("${DOCKER[@]}" ps -q | wc -l | tr -d ' ')"
      if [[ "${running}" -eq 0 ]]; then
        "${SCRIPT_DIR}/docker-ip6tables.sh" --restart
      elif [[ "${RESTART_DOCKER}" -eq 1 ]]; then
        "${SCRIPT_DIR}/docker-ip6tables.sh" --restart
      else
        "${SCRIPT_DIR}/docker-ip6tables.sh"
        warn "docker was not restarted (${running} containers running). Re-run with --restart-docker"
        warn "or restart it yourself before relying on IPv6 access."
      fi
    fi
  fi
fi

# ---- data dirs --------------------------------------------------------------
mkdir -p "${DATA}/redis" "${DATA}/mq" "${DATA}/minio" "${DATA}/pgdata" "${DATA}/caddy"
if [[ "$(id -u)" -eq 0 ]]; then
  chown -R 999:999 "${DATA}/mq"
elif command -v sudo >/dev/null 2>&1; then
  sudo chown -R 999:999 "${DATA}/mq"
else
  warn "cannot chown ${DATA}/mq to 999:999; run as root if rabbitmq crash-loops"
fi

# ---- certificate ------------------------------------------------------------
if [[ ! -f "${CERT}" || "${FORCE_CERTS}" -eq 1 ]]; then
  cert_args=()
  [[ -n "${HOST}" ]] && cert_args+=(--host "${HOST}")
  [[ -n "${IPV6}" ]] && cert_args+=(--ipv6 "${IPV6}")
  [[ "${FORCE_CERTS}" -eq 1 ]] && cert_args+=(--force)
  "${SCRIPT_DIR}/gen-certs.sh" "${cert_args[@]}"
else
  warn "keeping existing certificate ${CERT} (use --force-certs to regenerate)"
  [[ -n "${IPV6}" ]] && warn "check it carries IP:${IPV6} in the SAN"
fi

if [[ "${TRUST_CA}" -eq 1 ]]; then
  if [[ "$(id -u)" -eq 0 ]]; then
    "${REPO_ROOT}/proxy/trust-ca.sh"
  else
    sudo "${REPO_ROOT}/proxy/trust-ca.sh"
  fi
fi

# ---- compose ----------------------------------------------------------------
log "starting the stack"
if [[ "${BUILD}" -eq 1 ]]; then
  compose up -d --build
else
  warn "--no-build reuses existing images; URL or Caddyfile changes need a rebuild"
  compose up -d
fi

wait_for_migrator() {
  log "waiting for migrations to finish"
  if compose wait migrator; then
    return
  fi
  local container status attempt
  container="$(compose ps -a -q migrator || true)"
  if [[ -z "${container}" ]]; then
    warn "could not find the migrator container; check the logs"
    return
  fi
  for attempt in $(seq 1 120); do
    status="$("${DOCKER[@]}" inspect -f '{{.State.Status}} {{.State.ExitCode}}' "${container}" 2>/dev/null || true)"
    case "${status}" in
      "exited 0") log "migrations finished"; return ;;
      "exited "*)
        warn "migrator failed (${status}); follow it with:"
        warn "  docker compose -f docker-compose-allinone.yml logs migrator"
        return
        ;;
    esac
    sleep 2
  done
  warn "migrator still running; follow it with: docker compose -f docker-compose-allinone.yml logs -f migrator"
}

wait_for_migrator

log "recreating the services that read the updated URLs"
compose up -d --no-deps --force-recreate api worker beat-worker web admin space live proxy

compose ps

# ---- smoke test -------------------------------------------------------------
if [[ "${VERIFY}" -eq 1 ]] && command -v curl >/dev/null 2>&1; then
  log "waiting for ${PUBLIC_ORIGIN} to answer"
  for _ in $(seq 1 30); do
    if curl -k -s -o /dev/null --max-time 5 "${PUBLIC_ORIGIN}/"; then
      break
    fi
    sleep 2
  done
  printf '  %-14s %s\n' "path" "HTTP"
  for path in / /api/ /god-mode/ /spaces/; do
    code="$(curl -k -s -o /dev/null -w '%{http_code}' --max-time 10 "${PUBLIC_ORIGIN}${path}" || echo "000")"
    printf '  %-14s %s\n' "${path}" "${code}"
  done

  # CSRF sanity check: the admin setup form posts natively to the API. Fetch a
  # token and submit an empty sign-up; the view redirects (302) once CSRF
  # passes, so a 403 here points at cookies/origin/trusted origins.
  csrf_jar="$(mktemp)"; csrf_body="$(mktemp)"; csrf_resp="$(mktemp)"
  csrf_status="$(curl -k -s -o "${csrf_body}" -w '%{http_code}' -c "${csrf_jar}" \
    -H "Origin: ${PUBLIC_ORIGIN}" "${PUBLIC_ORIGIN}/auth/get-csrf-token/" || echo "000")"
  if [[ "${csrf_status}" == "200" ]]; then
    csrf_token="$(sed -n 's/.*"csrf_token"[[:space:]]*:[[:space:]]*"\([^"]*\)".*/\1/p' "${csrf_body}" | head -n1)"
    if [[ -n "${csrf_token}" ]]; then
      post_status="$(curl -k -s -o "${csrf_resp}" -w '%{http_code}' -b "${csrf_jar}" \
        -H "Origin: ${PUBLIC_ORIGIN}" -H "Referer: ${PUBLIC_ORIGIN}/god-mode/" \
        --data-urlencode "csrfmiddlewaretoken=${csrf_token}" \
        "${PUBLIC_ORIGIN}/api/instances/admins/sign-up/" || echo "000")"
      if [[ "${post_status}" == "403" ]]; then
        warn "CSRF check failed: POST /api/instances/admins/sign-up/ returned 403"
        warn "check: docker compose -f docker-compose-allinone.yml logs api | grep -i forbidden"
        warn "if the host was previously opened over https, clear its cookies and retry"
      else
        log "CSRF check passed (sign-up returned HTTP ${post_status})"
      fi
    else
      warn "CSRF check skipped: no csrf_token in /auth/get-csrf-token/ response"
    fi
  else
    warn "CSRF check skipped: /auth/get-csrf-token/ returned HTTP ${csrf_status}"
  fi
  rm -f "${csrf_jar}" "${csrf_body}" "${csrf_resp}"
fi

cat <<EOF

Plane is running at:

  ${PUBLIC_ORIGIN}/
  ${PUBLIC_ORIGIN}/god-mode/   (instance console)
  ${PUBLIC_ORIGIN}/spaces/     (public projects)

If the browser warns about the certificate, trust it on this host with:

  sudo proxy/trust-ca.sh

Next deploys can be just:

  deploy/all-in-one/scripts/deploy.sh
EOF
