#!/usr/bin/env bash
# Called by jobops-update.timer. Downloads the image GitHub built for the
# branch and restarts the container only when the image changed. Nothing is
# built on the server.
set -euo pipefail

APP_DIR="${APP_DIR:-/opt/jobops}"
BRANCH="${BRANCH:-main}"
cd "${APP_DIR}"

# Keep compose files and these scripts current.
git fetch --quiet --depth 1 origin "${BRANCH}"
if [ "$(git rev-parse HEAD)" != "$(git rev-parse "origin/${BRANCH}")" ]; then
  git checkout --quiet -B "${BRANCH}" "origin/${BRANCH}"
  install -m 0755 deploy/hetzner/update.sh /usr/local/bin/jobops-update
fi

# Older installs used a timer counted from the last run, which stops for good
# after a systemd reload (it stalled on 2026-12-08). A wall-clock schedule
# cannot stall, so switch to it once.
TIMER=/etc/systemd/system/jobops-update.timer
if [ -f "${TIMER}" ] && ! grep -q '^OnCalendar=' "${TIMER}"; then
  cat > "${TIMER}" <<'UNIT'
[Unit]
Description=Check for JobOps updates every 5 minutes

[Timer]
OnCalendar=*:0/5
Persistent=true

[Install]
WantedBy=timers.target
UNIT
  systemctl daemon-reload
  systemctl restart jobops-update.timer
  echo "[jobops] update timer switched to a fixed 5-minute schedule"
fi

# Job feed (jobfeed/, docs/adr/0001): stock Node image + code from this checkout.
# (Re)start it when its code or compose file changed, or when it is not running.
# A problem here never stops the JobOps update below.
jobfeed_up() {
  local rev stamp=/var/lib/jobfeed.rev
  rev=$(git rev-parse HEAD:jobfeed HEAD:deploy/jobfeed 2>/dev/null | tr '\n' ' ') || return 0
  if [ "$(cat "${stamp}" 2>/dev/null)" != "${rev}" ] || ! docker ps --format '{{.Names}}' | grep -qx jobfeed; then
    mkdir -p /opt/jobfeed-data
    docker compose -f deploy/jobfeed/compose.yml up -d --force-recreate || return 1
    echo "${rev}" > "${stamp}"
    echo "[jobfeed] running code ${rev}"
  fi
}
jobfeed_up || echo "[jobfeed] could not start; JobOps update continues"

before=$(docker image inspect --format '{{.Id}}' "${JOBOPS_IMAGE}" 2>/dev/null || true)
# Pull the image directly: `docker compose pull` honours the override's
# `pull_policy: missing` and skips an image that is already present, so the
# server never saw new builds.
if ! docker pull --quiet "${JOBOPS_IMAGE}" >/dev/null; then
  echo "[jobops] image ${JOBOPS_IMAGE} not available yet (GitHub may still be building it)"
  exit 0
fi
after=$(docker image inspect --format '{{.Id}}' "${JOBOPS_IMAGE}")

if [ "${before}" != "${after}" ] || ! docker ps --format '{{.Names}}' | grep -qx job-ops; then
  echo "[jobops] starting image ${after}"
  docker compose up -d --no-build --remove-orphans
  docker image prune -f >/dev/null
fi
