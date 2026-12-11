#!/usr/bin/env bash
# Merge { "ip6tables": true } into /etc/docker/daemon.json.
#
# Docker's published ports on an IPv6-only front end need ip6tables enabled;
# without it, containers cannot program the v6 NAT rules and the proxy is
# unreachable from the outside.
#
# The current file is backed up before the change. Restarting Docker restarts
# every running container on the host, so the restart is opt-in (--restart).
#
#   sudo deploy/all-in-one/scripts/docker-ip6tables.sh --restart
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
# shellcheck source=lib.sh
source "${SCRIPT_DIR}/lib.sh"

DAEMON_JSON="/etc/docker/daemon.json"
RESTART=0
DRY_RUN=0

while [[ $# -gt 0 ]]; do
  case "$1" in
    --restart) RESTART=1; shift ;;
    --dry-run) DRY_RUN=1; shift ;;
    --file) DAEMON_JSON="${2:?--file needs a path}"; shift 2 ;;
    -h|--help)
      cat <<'EOF'
Usage: docker-ip6tables.sh [--restart] [--dry-run] [--file PATH]

  --restart   Restart docker after writing the file (restarts ALL containers)
  --dry-run   Print the resulting JSON and exit without writing
  --file      Alternate daemon.json path (default: /etc/docker/daemon.json)
EOF
      exit 0
      ;;
    *) die "unknown option: $1" ;;
  esac
done

if [[ "${DRY_RUN}" -eq 0 && "$(id -u)" -ne 0 ]]; then
  exec sudo -E "$0" "$@"
fi

require_cmd python3

python3 - "${DAEMON_JSON}" "${DRY_RUN}" <<'PY'
import json
import os
import shutil
import sys
import time

path, dry_run = sys.argv[1], sys.argv[2] == "1"

data = {}
if os.path.exists(path):
    with open(path, encoding="utf-8") as handle:
        raw = handle.read().strip()
    if raw:
        try:
            data = json.loads(raw)
        except json.JSONDecodeError as error:
            sys.exit(f"refusing to edit invalid JSON in {path}: {error}")
    if not isinstance(data, dict):
        sys.exit(f"refusing to edit {path}: the root is not an object")

if data.get("ip6tables") is True:
    print(f"{path}: ip6tables already enabled")
    sys.exit(0)

data["ip6tables"] = True
rendered = json.dumps(data, indent=2) + "\n"

if dry_run:
    print(rendered, end="")
    sys.exit(0)

if os.path.exists(path):
    backup = f"{path}.bak.{int(time.time())}"
    shutil.copy2(path, backup)
    print(f"backup written to {backup}")

os.makedirs(os.path.dirname(path) or ".", exist_ok=True)
with open(path, "w", encoding="utf-8") as handle:
    handle.write(rendered)

json.loads(rendered)  # sanity check the result we just wrote
print(f"{path}: ip6tables enabled")
PY

if [[ "${DRY_RUN}" -eq 1 ]]; then
  exit 0
fi

if [[ "${RESTART}" -eq 1 ]]; then
  log "restarting docker (all containers will restart)"
  if command -v systemctl >/dev/null 2>&1; then
    systemctl restart docker
  else
    service docker restart
  fi
  log "docker restarted"
else
  warn "restart docker to apply the change: sudo systemctl restart docker"
  warn "or re-run with --restart (this restarts every container on the host)"
fi
