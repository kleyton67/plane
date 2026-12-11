#!/usr/bin/env bash
# Trust the local TLS material of the all-in-one stack on this host.
#
# Use it when browsers/curl on the host complain about the self-signed
# certificate served by the Caddy proxy. It trusts, in order of preference:
#   1. the Caddy internal root CA (data/caddy/pki/authorities/local/root.crt);
#   2. the custom certificate created by scripts/gen-certs.sh.
#
# Needs root (or sudo) because it writes to the system trust store.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
REPO_ROOT="$(cd "${SCRIPT_DIR}/.." && pwd)"
DATA_DIR="${PLANE_DATA_DIR:-${REPO_ROOT}/data}"
[[ "${DATA_DIR}" = /* ]] || DATA_DIR="${REPO_ROOT}/${DATA_DIR}"

CADDY_CA="${DATA_DIR}/caddy/pki/authorities/local/root.crt"
CUSTOM_CERT="${DATA_DIR}/caddy/custom-certs/plane.crt"
TARGET_NAME="plane-local-ca.crt"

log() { printf '\033[1;34m[trust-ca]\033[0m %s\n' "$*"; }
die() { printf '\033[1;31m[trust-ca]\033[0m %s\n' "$*" >&2; exit 1; }

[[ "$(id -u)" -eq 0 ]] || die "run as root (sudo $0)"

if [[ -f "${CADDY_CA}" ]]; then
  SOURCE_CERT="${CADDY_CA}"
  log "using Caddy internal CA: ${SOURCE_CERT}"
elif [[ -f "${CUSTOM_CERT}" ]]; then
  SOURCE_CERT="${CUSTOM_CERT}"
  log "using custom certificate: ${SOURCE_CERT}"
else
  die "no certificate found; run scripts/gen-certs.sh first or let the proxy boot once"
fi

if command -v update-ca-certificates >/dev/null 2>&1; then
  install -m 0644 "${SOURCE_CERT}" "/usr/local/share/ca-certificates/${TARGET_NAME}"
  update-ca-certificates
elif command -v update-ca-trust >/dev/null 2>&1; then
  install -m 0644 "${SOURCE_CERT}" "/etc/pki/ca-trust/source/anchors/${TARGET_NAME}"
  update-ca-trust extract
elif command -v trust >/dev/null 2>&1; then
  install -m 0644 "${SOURCE_CERT}" "/etc/ca-certificates/trust-source/anchors/${TARGET_NAME}"
  trust extract-compat
else
  die "no supported trust-store tool found (update-ca-certificates, update-ca-trust, trust)"
fi

log "certificate trusted. curl and browsers on this host should stop warning."
