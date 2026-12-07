# Deploy JobOps on a Hetzner server

Everything runs on the server; nothing is needed on a local computer.

## One-time setup

Open the server's console (Hetzner Cloud Console > your server > Console, or SSH) and run as root:

```bash
curl -fsSL https://raw.githubusercontent.com/rzvsd/jobops/main/deploy/hetzner/bootstrap.sh | bash
```

Optional settings, put in front of `bash`: `JOBOPS_PORT=8080` (default 3005), `JOBOPS_BRANCH=main`, `JOBOPS_DIR=/opt/jobops`.

The script installs Docker if missing, adds swap on small servers, clones this repo to `/opt/jobops`, builds and starts the app, and installs a systemd timer.

## Updates

`jobops-update.timer` checks GitHub every 5 minutes. When the branch has new commits it pulls them and rebuilds the container. Data in `/opt/jobops/data` is kept.

Run an update now: `systemctl start jobops-update`. Logs: `journalctl -u jobops-update -n 50` and `docker logs job-ops --tail 100`.
