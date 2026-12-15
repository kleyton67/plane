#!/usr/bin/env bash
# Render the env templates of the all-in-one stack into the repository:
#   .env
#   apps/api/.env
#   apps/web/.env, apps/admin/.env, apps/space/.env
#   apps/live/.env
#
# Existing files are kept unless --force is given.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

HOST="plane.home.arpa"
IPV6=""
FORCE=0
SECRET=""
DATA_DIR="./data"

usage() {
  cat <<'EOF'
Usage: gen-envs.sh [options]

  --host <name>    Public host name used in URLs (default: plane.home.arpa)
  --ipv6 <addr>    Optional IPv6 address to keep in the generated certificate
  --data-dir <p>   Host root directory for the data volumes (default: ./data)
  --root-path <p>  Alias for --data-dir
  --secret <s>     Reuse one secret instead of generating a random one
  --force          Overwrite existing env files
  -h, --help       Show this help
EOF
}

while [[ $# -gt 0 ]]; do
  case "$1" in
    --host) HOST="${2:?--host needs a value}"; shift 2 ;;
    --ipv6) IPV6="${2:?--ipv6 needs a value}"; shift 2 ;;
    --data-dir|--root-path|--volumes-path) DATA_DIR="${2:?$1 needs a value}"; shift 2 ;;
    --secret) SECRET="${2:?--secret needs a value}"; shift 2 ;;
    --force) FORCE=1; shift ;;
    -h|--help) usage; exit 0 ;;
    *) die "unknown option: $1" ;;
  esac
done

# Reuse the secret already present when only some env files are missing; a fresh
# random secret against an existing database volume breaks authentication.
DATA_DIR="$(normalize_path_option "${DATA_DIR}")"

if [[ -z "${SECRET}" ]]; then
  SECRET="$(read_env_var "${REPO_ROOT}/.env" POSTGRES_PASSWORD)"
  [[ -n "${SECRET}" ]] || SECRET="$(read_env_var "${REPO_ROOT}/apps/api/.env" SECRET_KEY)"
  [[ -n "${SECRET}" ]] || SECRET="$(random_secret)"
fi

render() {
  local template="$1" destination="$2"
  if [[ -f "${destination}" && "${FORCE}" -ne 1 ]]; then
    warn "keeping existing ${destination#"${REPO_ROOT}"/} (use --force to overwrite)"
    return
  fi
  mkdir -p "$(dirname "${destination}")"
  sed \
    -e "s|__PLANE_HOST__|${HOST}|g" \
    -e "s|__PLANE_IPV6__|${IPV6}|g" \
    -e "s|__PLANE_DATA_DIR__|${DATA_DIR}|g" \
    -e "s|__SECRET__|${SECRET}|g" \
    "${template}" >"${destination}"
  chmod 600 "${destination}"
  log "wrote ${destination#"${REPO_ROOT}"/}"
}

render "${DEPLOY_DIR}/env/root.env.example" "${REPO_ROOT}/.env"
render "${DEPLOY_DIR}/env/api.env.example" "${REPO_ROOT}/apps/api/.env"

for app in web admin space; do
  render "${DEPLOY_DIR}/env/web.env.example" "${REPO_ROOT}/apps/${app}/.env"
done

render "${DEPLOY_DIR}/env/live.env.example" "${REPO_ROOT}/apps/live/.env"

log "env files ready for host ${HOST}"
