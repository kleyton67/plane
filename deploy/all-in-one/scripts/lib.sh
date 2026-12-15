#!/usr/bin/env bash
# Shared helpers for the all-in-one scripts.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/../../.." && pwd)"
DEPLOY_DIR="${REPO_ROOT}/deploy/all-in-one"
COMPOSE_FILE="${REPO_ROOT}/docker-compose-allinone.yml"

log()  { printf '\033[1;34m[plane]\033[0m %s\n' "$*"; }
warn() { printf '\033[1;33m[plane]\033[0m %s\n' "$*" >&2; }
die()  { printf '\033[1;31m[plane]\033[0m %s\n' "$*" >&2; exit 1; }

require_cmd() {
  command -v "$1" >/dev/null 2>&1 || die "missing command: $1"
}

require_repo() {
  [[ -f "${COMPOSE_FILE}" ]] || die "run this from a clone of Plane (missing ${COMPOSE_FILE})"
  require_cmd docker
}

# Docker may only be reachable through sudo (user not in the docker group).
# Sets the DOCKER array used by every command in the deploy script.
resolve_docker() {
  if docker info >/dev/null 2>&1; then
    DOCKER=(docker)
    return
  fi
  if command -v sudo >/dev/null 2>&1; then
    # Passwordless sudo first; fall back to an interactive prompt on a TTY.
    if sudo -n docker info >/dev/null 2>&1 || { [[ -t 0 ]] && sudo docker info >/dev/null 2>&1; }; then
      DOCKER=(sudo docker)
      return
    fi
  fi
  die "cannot talk to the Docker daemon; add your user to the docker group or run this with sudo"
}

# First global IPv6 address of the host, if any (excludes link-local).
detect_global_ipv6() {
  command -v ip >/dev/null 2>&1 || return 0
  local addresses preferred
  addresses="$(ip -6 addr show scope global 2>/dev/null | awk '/inet6/ {print $2}' | cut -d/ -f1)"
  # Prefer global unicast (2000::/3) over a ULA (fc00::/7) when both exist.
  preferred="$(printf '%s\n' "${addresses}" | grep -E '^[23]' | head -n1 || true)"
  if [[ -n "${preferred}" ]]; then
    printf '%s\n' "${preferred}"
  else
    printf '%s\n' "${addresses}" | head -n1
  fi
}

# Read KEY from an env file (last assignment wins). Handles an optional `export`,
# surrounding whitespace, CRLF and single or double quotes. Always exits 0 so a
# missing key never trips `set -e` at the call site.
read_env_var() {
  local file="$1" key="$2" line value
  [[ -f "${file}" ]] || return 0
  line="$(grep -E "^[[:space:]]*(export[[:space:]]+)?${key}=" "${file}" | tail -n1 || true)"
  [[ -n "${line}" ]] || return 0
  value="${line#*=}"
  value="${value%$'\r'}"
  value="${value#"${value%%[![:space:]]*}"}"
  value="${value%"${value##*[![:space:]]}"}"
  if [[ "${value}" =~ ^\"(.*)\"$ ]]; then
    value="${BASH_REMATCH[1]}"
  elif [[ "${value}" =~ ^\'(.*)\'$ ]]; then
    value="${BASH_REMATCH[1]}"
  fi
  printf '%s\n' "${value}"
}

# Absolute path of a maybe-relative directory, resolved against the repo root.
resolve_path() {
  local path="$1"
  if [[ "${path}" != /* ]]; then
    path="${REPO_ROOT}/${path}"
  fi
  if command -v realpath >/dev/null 2>&1; then
    realpath -m "${path}"
  else
    printf '%s\n' "${path}"
  fi
}

# Data directory: shell env wins over .env (same precedence Docker Compose uses).
data_dir() {
  local from_env="${PLANE_DATA_DIR:-}"
  if [[ -z "${from_env}" ]]; then
    from_env="$(read_env_var "${REPO_ROOT}/.env" PLANE_DATA_DIR)"
  fi
  resolve_path "${from_env:-./data}"
}

# Normalize a host path option: expand a leading ~, drop trailing slashes.
normalize_path_option() {
  local path="$1"
  [[ -n "${path}" ]] || die "path option cannot be empty"
  path="${path/#\~/${HOME:-}}"
  [[ -n "${path}" ]] || die "path option cannot be empty"
  while [[ "${path}" != "/" && "${path}" == */ ]]; do
    path="${path%/}"
  done
  printf '%s\n' "${path}"
}

random_secret() {
  if command -v openssl >/dev/null 2>&1; then
    openssl rand -hex 24
  else
    head -c 24 /dev/urandom | od -An -tx1 | tr -d ' \n'
  fi
}

# Parse a public base URL into globals used by the deploy scripts.
# Accepts https://plane.example.com, https://[2804:...:70f5]:8443 and http://host:8080.
# Sets: PUBLIC_SCHEME, PUBLIC_AUTHORITY, PUBLIC_HOST, PUBLIC_PORT,
#       PUBLIC_HAS_PORT (1 when the URL spelled the port out), PUBLIC_IPV6,
#       PUBLIC_ORIGIN.
parse_public_url() {
  local url="${1%/}"
  [[ "${url}" =~ ^(https?)://([^/]+)(/.*)?$ ]] || die "invalid public URL: ${1}"
  PUBLIC_SCHEME="${BASH_REMATCH[1]}"
  PUBLIC_AUTHORITY="${BASH_REMATCH[2]}"
  [[ -n "${BASH_REMATCH[3]:-}" ]] && warn "ignoring the path in ${1}; use the origin only"

  PUBLIC_IPV6=""
  PUBLIC_HAS_PORT=0
  if [[ "${PUBLIC_AUTHORITY}" == \[*\]* ]]; then
    PUBLIC_IPV6="${PUBLIC_AUTHORITY#\[}"
    PUBLIC_IPV6="${PUBLIC_IPV6%%\]*}"
    local rest="${PUBLIC_AUTHORITY#*\]}"
    PUBLIC_HOST="${PUBLIC_IPV6}"
    PUBLIC_PORT="${rest#:}"
    [[ "${PUBLIC_PORT}" == "${rest}" ]] && PUBLIC_PORT=""
  else
    PUBLIC_HOST="${PUBLIC_AUTHORITY%%:*}"
    PUBLIC_PORT="${PUBLIC_AUTHORITY#*:}"
    [[ "${PUBLIC_PORT}" == "${PUBLIC_AUTHORITY}" ]] && PUBLIC_PORT=""
  fi
  [[ -n "${PUBLIC_PORT}" ]] && PUBLIC_HAS_PORT=1

  if [[ -z "${PUBLIC_PORT}" ]]; then
    if [[ "${PUBLIC_SCHEME}" == "https" ]]; then
      PUBLIC_PORT=443
    else
      PUBLIC_PORT=80
    fi
  fi
  PUBLIC_ORIGIN="${PUBLIC_SCHEME}://${PUBLIC_AUTHORITY}"
}

# Set (or append) KEY=VALUE in an env file without restructuring it.
set_env_var() {
  local file="$1" key="$2" value="$3"
  [[ -f "${file}" ]] || die "missing env file: ${file}"
  local tmp
  tmp="$(mktemp)"
  awk -v key="${key}" -v value="${value}" '
    BEGIN { done = 0 }
    index($0, key "=") == 1 { print key "=" value; done = 1; next }
    { print }
    END { if (!done) print key "=" value }
  ' "${file}" >"${tmp}"
  mv "${tmp}" "${file}"
  chmod 600 "${file}"
}
