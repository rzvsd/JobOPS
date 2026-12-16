# Deploy JobOps on a Hetzner server

Everything runs on the server; nothing is needed on a local computer.

## One-time setup

Open the server's console (Hetzner Cloud Console > your server > Console, or SSH) and run as root:

```bash
curl -fsSL https://raw.githubusercontent.com/rzvsd/JobOPS/main/deploy/hetzner/bootstrap.sh | bash
```

Optional settings, put in front of `bash`: `JOBOPS_PORT=8080` (default 3005), `JOBOPS_BRANCH=main`, `JOBOPS_DIR=/opt/jobops`.

The script installs Docker if missing, adds swap on small servers, clones this repo to `/opt/jobops`, downloads the image GitHub built (`ghcr.io/rzvsd/job-ops:main`), starts the app, and installs a systemd timer. Nothing is built on the server: building needs about 20 GB of disk and 15 minutes.

The image is built by `.github/workflows/server-image.yml` on every push to `main`. Actions must be enabled on the repository, and the `job-ops` package must be public (or the server must `docker login ghcr.io`).

## Updates

`jobops-update.timer` checks every 5 minutes. When GitHub has published a new image it downloads it and restarts the container, which takes about a minute. Data in `/opt/jobops/data` is kept.

Run an update now: `systemctl start jobops-update`. Logs: `journalctl -u jobops-update -n 50` and `docker logs job-ops --tail 100`.

## Job feed (port 3011)

The same update timer also runs the job feed (`jobfeed/`, see `jobfeed/README.md`): it starts
`deploy/jobfeed/compose.yml` (stock `node:22-alpine`, code from `/opt/jobops/jobfeed`, data in
`/opt/jobfeed-data`) and recreates it when the feed's code changes. It is its own compose project, so JobOps
updates never remove it. Open `http://100.89.63.96:3011` over Tailscale. Check it with `docker ps --filter name=jobfeed`
and `docker logs --tail 50 jobfeed`.
