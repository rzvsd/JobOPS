# 0001 — The job feed is a separate small app beside JobOps

- Status: accepted (2026-12-16, owner in grill)
- Context: The owner felt JobOps (search + auto-apply) was not working as intended and wanted a simple, reliable
  feed: collect matching jobs every 2 hours, read them, apply on the original site.
- Decision: Build `jobfeed/` as its own app in this repo: Node 22, no npm dependencies (built-in `node:sqlite`,
  `fetch`, `http`), its own container (stock `node:22-alpine`, code mounted from the repo checkout), its own
  data folder and port 3011. JobOps keeps running untouched.
- Consequences: A JobOps failure cannot take the feed down, and no image build is needed: the existing update
  timer pulls the repo and restarts the feed when its files change. The two apps share no database; linking
  them (for example sending a feed job to JobOps auto-apply) is later work.
