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
SKIP_ENVS=0
BUILD=1
FORCE_CERTS=0
ENABLE_IP6TABLES=1
RESTART_DOCKER=0
TRUST_CA=0
VERIFY=1
DRY_RUN=0
DATA_DIR_OPTION=""

usage() {
  cat <<'EOF'
Usage: deploy.sh [options]

  --public-url URL     Public origin (DNS or IPv6 literal). Defaults to the saved
                       PLANE_PUBLIC_URL, the host's global IPv6, or plane.home.arpa.
                         --public-url "https://[2804:14c:49e:102c:9e6b:ff:fe0f:70f5]:8443"
                         --public-url https://plane.example.com
  --port <port>        Port for the URL when it is derived automatically (default 443)
  --host <name>        Host name for the certificate when not passing --public-url
  --ipv6 <addr>        IPv6 for the certificate when not passing --public-url
  --data-dir PATH      Host root directory for the data volumes (Postgres, Redis,
                       RabbitMQ, MinIO, Caddy); written to PLANE_DATA_DIR in .env.
                       Relative paths resolve against the repository root.
  --root-path PATH     Alias for --data-dir (also --volumes-path)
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
    --host) HOST="${2:?--host needs a value}"; shift 2 ;;
    --ipv6) IPV6="${2:?--ipv6 needs a value}"; shift 2 ;;
    --data-dir|--root-path|--volumes-path) DATA_DIR_OPTION="${2:?$1 needs a value}"; shift 2 ;;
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

if [[ -n "${PORT}" && ! "${PORT}" =~ ^[0-9]+$ ]]; then
  die "--port must be a number between 1 and 65535 (got: ${PORT})"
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
# `--port` sets the port of the origin when the URL did not spell one out
# (whether it came from --public-url or from the saved PLANE_PUBLIC_URL).
if [[ -n "${PORT}" && "${PUBLIC_HAS_PORT}" -eq 0 ]]; then
  PUBLIC_URL="${PUBLIC_SCHEME}://${PUBLIC_AUTHORITY}:${PORT}"
  parse_public_url "${PUBLIC_URL}"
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
  cat <<EOF

Plan:
  1. env files:               ${env_action} (${REPO_ROOT}/{.env,apps/*/.env})
  2. URLs/CORS/port:          ${PUBLIC_ORIGIN} (proxy port ${PUBLIC_PORT})
  3. certificate:             host=${HOST:-<default>} ipv6=${IPV6:-<none>} force=$([[ "${FORCE_CERTS}" -eq 1 ]] && echo yes || echo no)
  4. data dirs:               ${DATA}/{redis,mq,minio,pgdata,caddy}
  5. compose:                 up -d${build_flag}
  6. migrator + recreate:     api worker beat-worker web admin space live proxy
  7. smoke test:              ${verify_action}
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
