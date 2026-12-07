#!/usr/bin/env bash
# Called by jobops-update.timer. Redeploys only when the tracked branch moved.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/jobops}"
BRANCH="${BRANCH:-main}"
cd "${APP_DIR}"

git fetch --quiet --depth 1 origin "${BRANCH}"
local_rev=$(git rev-parse HEAD)
remote_rev=$(git rev-parse "origin/${BRANCH}")

if [ "${local_rev}" = "${remote_rev}" ] && docker ps --format '{{.Names}}' | grep -qx job-ops; then
  exit 0
fi

echo "[jobops] deploying ${remote_rev} (was ${local_rev})"
git checkout --quiet -B "${BRANCH}" "origin/${BRANCH}"
GITHUB_TOKEN="" docker compose up -d --build --remove-orphans
docker image prune -f >/dev/null
echo "[jobops] deployed ${remote_rev}"
