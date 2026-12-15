#!/usr/bin/env bash
# Create the self-signed certificate the Caddy proxy serves on :443.
#
#   data/caddy/custom-certs/plane.crt
#   data/caddy/custom-certs/plane.key
#
# SAN covers localhost, the configured host name and, when provided, one IPv6
# address (pass --ipv6 or set PLANE_IPV6).
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

HOST="${PLANE_HOST:-plane.home.arpa}"
IPV6="${PLANE_IPV6:-}"
FORCE=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="${2:?--host needs a value}"; shift 2 ;;
    --ipv6) IPV6="${2:?--ipv6 needs a value}"; shift 2 ;;
    --force) FORCE=1; shift ;;
    -h|--help)
      echo "Usage: gen-certs.sh [--host name] [--ipv6 addr] [--force]"
      exit 0
      ;;
    *) die "unknown option: $1" ;;
  esac
done

# An IPv6 literal passed as --host belongs in the IP SAN, not in DNS:.
HOST="${HOST#[}"
HOST="${HOST%]}"
if [[ "${HOST}" == *:* ]]; then
  IPV6="${IPV6:-${HOST}}"
  HOST="plane.home.arpa"
fi

require_cmd openssl
DATA="$(data_dir)"
CERT_DIR="${DATA}/caddy/custom-certs"
CERT="${CERT_DIR}/plane.crt"
KEY="${CERT_DIR}/plane.key"

mkdir -p "${CERT_DIR}"

if [[ -f "${CERT}" && -f "${KEY}" && "${FORCE}" -ne 1 ]]; then
  warn "certificate already exists at ${CERT} (use --force to regenerate)"
  exit 0
fi

SAN="DNS:localhost,DNS:${HOST},IP:127.0.0.1,IP:::1"
if [[ -n "${IPV6}" ]]; then
  SAN="${SAN},IP:${IPV6}"
fi

log "generating certificate for ${HOST}${IPV6:+ and ${IPV6}}"
openssl req -x509 -newkey ec -pkeyopt ec_paramgen_curve:prime256v1 -nodes \
  -keyout "${KEY}" \
  -out "${CERT}" \
  -days 365 \
  -subj "/CN=${HOST}" \
  -addext "subjectAltName=${SAN}"

chmod 600 "${KEY}"
chmod 644 "${CERT}"

log "certificate written to ${CERT}"
log "trust it on clients with: sudo ${REPO_ROOT}/proxy/trust-ca.sh"
