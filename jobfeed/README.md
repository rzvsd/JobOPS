# Job Feed

A small app beside JobOps: every 2 hours it collects job listings from free sources, keeps the ones that match a
**persona** (keywords, exclude words, places, remote), and lists them on one page with a link to apply on the
original site. Terms: [`GLOSSARY.md`](../GLOSSARY.md). Decisions: [`docs/adr/`](../docs/adr/).

- Open: `http://100.89.63.96:3011` (Tailscale).
- **Feed**: filters, `NEW` since your last visit, click a title for the description, **Apply ↗** opens the posting.
  Save / Applied / Hide are kept per persona.
- **Personas**: edit keywords, exclude words (title only), places (`EU`, `EMEA`, `UK`, `US`, `UAE`, countries,
  cities; `remote EMEA` = remote jobs only) and the remote switch. Saving re-filters everything already collected.
- **Settings**: Adzuna key (free, developer.adzuna.com), Greenhouse / Lever / Ashby company lists, Run now, last
  run per source.

Sources: Arbeitnow, Remotive (every 6 h), Working Nomads, Greenhouse, Lever, Ashby, Adzuna (every 6 h, needs key),
eJobs, BestJobs, and Google Jobs through SerpApi (once a day, needs a free key from serpapi.com; it lists LinkedIn,
Indeed and Glassdoor postings, so the feed sees those boards without scraping them). Run now never spends extra
Google Jobs searches. Jobs posted more than 14 days ago are not collected; jobs older than 45 days are removed unless
saved or applied.

## Develop

Node 22.18+ only, no `npm install`:

```bash
npm --prefix jobfeed test                                   # all tests
DATA_DIR=/tmp/jf npm --prefix jobfeed start                 # http://localhost:3011
node --disable-warning=ExperimentalWarning jobfeed/scripts/screenshot.mjs /tmp/shots   # needs Playwright
```

## Deploy

`deploy/jobfeed/compose.yml` runs this folder in the stock `node:22-alpine` image with data in
`/opt/jobfeed-data`. The server's existing update timer (`deploy/hetzner/update.sh`, every 5 min) pulls `main`
and recreates the container when `jobfeed/` or `deploy/jobfeed/` changed. Logs: `docker logs jobfeed`.
