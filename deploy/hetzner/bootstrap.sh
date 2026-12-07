#!/usr/bin/env bash
# One-time setup of JobOps on a fresh or existing Hetzner (Debian/Ubuntu) server.
# Run as root (or with sudo):
#   curl -fsSL https://raw.githubusercontent.com/rzvsd/jobops/main/deploy/hetzner/bootstrap.sh | sudo bash
# After this, the server checks GitHub every 5 minutes and redeploys itself
# when the branch changes, so no one needs to SSH in again.
set -euo pipefail

REPO_URL="${JOBOPS_REPO_URL:-https://github.com/rzvsd/jobops.git}"
BRANCH="${JOBOPS_BRANCH:-main}"
APP_DIR="${JOBOPS_DIR:-/opt/jobops}"
PORT="${JOBOPS_PORT:-3005}"

log() { printf '\n[jobops] %s\n' "$*"; }

if [ "$(id -u)" -ne 0 ]; then
  echo "Please run as root (sudo)." >&2
  exit 1
fi

log "Checking port ${PORT} is free"
if ss -tln 2>/dev/null | awk '{print $4}' | grep -qE "[:.]${PORT}\$"; then
  if ! docker ps --format '{{.Names}}' 2>/dev/null | grep -qx job-ops; then
    echo "Port ${PORT} is already used by something else. Re-run with JOBOPS_PORT=<free port>." >&2
    exit 1
  fi
fi

if ! command -v git >/dev/null 2>&1 || ! command -v curl >/dev/null 2>&1; then
  log "Installing git and curl"
  apt-get update -y && apt-get install -y git curl ca-certificates
fi

if ! command -v docker >/dev/null 2>&1; then
  log "Installing Docker"
  curl -fsSL https://get.docker.com | sh
fi
if ! docker compose version >/dev/null 2>&1; then
  log "Installing the Docker Compose plugin"
  apt-get update -y && apt-get install -y docker-compose-plugin
fi

# Building the image needs more memory than the smallest servers have.
mem_mb=$(awk '/MemTotal/ {print int($2/1024)}' /proc/meminfo)
if [ "$mem_mb" -lt 6000 ] && ! swapon --show | grep -q .; then
  log "Adding a 4 GB swap file (server has ${mem_mb} MB RAM)"
  fallocate -l 4G /swapfile && chmod 600 /swapfile && mkswap /swapfile && swapon /swapfile
  grep -q '^/swapfile ' /etc/fstab || echo '/swapfile none swap sw 0 0' >> /etc/fstab
fi

if [ -d "${APP_DIR}/.git" ]; then
  log "Updating existing checkout in ${APP_DIR}"
  git -C "${APP_DIR}" fetch --depth 1 origin "${BRANCH}"
  git -C "${APP_DIR}" checkout -B "${BRANCH}" "origin/${BRANCH}"
else
  log "Cloning ${REPO_URL} (${BRANCH}) into ${APP_DIR}"
  git clone --depth 1 --branch "${BRANCH}" "${REPO_URL}" "${APP_DIR}"
fi

cd "${APP_DIR}"
touch .env
mkdir -p data

# Publish on the chosen port instead of the default 3005.
cat > docker-compose.override.yml <<YAML
services:
  job-ops:
    ports: !override
      - "${PORT}:3001"
YAML

cat > /etc/jobops.env <<ENV
APP_DIR=${APP_DIR}
BRANCH=${BRANCH}
ENV

install -m 0755 "${APP_DIR}/deploy/hetzner/update.sh" /usr/local/bin/jobops-update

cat > /etc/systemd/system/jobops-update.service <<'UNIT'
[Unit]
Description=Pull and redeploy JobOps when its branch changes
After=network-online.target docker.service
Wants=network-online.target

[Service]
Type=oneshot
EnvironmentFile=/etc/jobops.env
ExecStart=/usr/local/bin/jobops-update
UNIT

cat > /etc/systemd/system/jobops-update.timer <<'UNIT'
[Unit]
Description=Check for JobOps updates every 5 minutes

[Timer]
OnBootSec=2min
OnUnitActiveSec=5min
Persistent=true

[Install]
WantedBy=timers.target
UNIT

systemctl daemon-reload
systemctl enable --now jobops-update.timer

log "Building and starting JobOps (the first build takes 5-15 minutes)"
GITHUB_TOKEN="" docker compose up -d --build

ip=$(curl -fsS https://api.ipify.org 2>/dev/null || hostname -I | awk '{print $1}')
log "Done. Open http://${ip}:${PORT} to create the first account."
log "Logs: journalctl -u jobops-update -n 50   |   docker logs job-ops --tail 100"
