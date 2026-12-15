#!/usr/bin/env bash
# Update the all-in-one stack after pulling new code.
#
#   deploy/all-in-one/scripts/update.sh            # pull + rebuild the front ends
#   deploy/all-in-one/scripts/update.sh --all      # pull + rebuild every image
#   PLANE_GIT_REMOTE=origink deploy/all-in-one/scripts/update.sh
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

REMOTE="${PLANE_GIT_REMOTE:-origin}"
BRANCH="${PLANE_GIT_BRANCH:-preview}"
REBUILD_ALL=0
SKIP_PULL=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --all) REBUILD_ALL=1; shift ;;
    --no-pull) SKIP_PULL=1; shift ;;
    --remote) REMOTE="${2:?--remote needs a value}"; shift 2 ;;
    --branch) BRANCH="${2:?--branch needs a value}"; shift 2 ;;
    -h|--help)
      echo "Usage: update.sh [--all] [--no-pull] [--remote name] [--branch name]"
      exit 0
      ;;
    *) die "unknown option: $1" ;;
  esac
done

require_repo
resolve_docker

if [[ "${SKIP_PULL}" -eq 0 ]]; then
  require_cmd git
  log "pulling ${REMOTE}/${BRANCH}"
  git -C "${REPO_ROOT}" fetch "${REMOTE}" "${BRANCH}"
  git -C "${REPO_ROOT}" merge --ff-only "${REMOTE}/${BRANCH}"
fi

compose() {
  "${DOCKER[@]}" compose --project-directory "${REPO_ROOT}" -f "${COMPOSE_FILE}" "$@"
}

if [[ "${REBUILD_ALL}" -eq 1 ]]; then
  log "rebuilding every service"
  compose up -d --build
else
  log "rebuilding the front ends (API changes need --all or a manual api rebuild)"
  compose build web admin space live
  compose up -d --no-deps web admin space live
fi

compose ps
log "update finished"
