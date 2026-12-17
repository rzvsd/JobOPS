# PRD — JobOps / Job Feed

## Goal
A small job feed app (`jobfeed/`) beside JobOps on the Hetzner server. Every 2 hours it collects job listings from
free sources, keeps the ones that match a persona (keywords, exclude words, places, remote), and shows them on one
private page where the owner reads the description and clicks through to apply on the original site.
Finished = persona 1 (Razvan) sees fresh matching jobs on the page over Tailscale, with no manual server work.

## Users
- Razvan (persona 1) now, Andreea (persona 2) later. Desktop browser or phone on Tailscale. Checks the page a few
  times a day, saves or hides jobs, applies on the source site.

## Out of scope
- LinkedIn and Indeed (they block collectors). Revisit later.
- Auto-apply from the feed (JobOps keeps its own auto-apply; integration maybe later).
- Emails, push alerts, public (non-Tailscale) link.
- Any change to JobOps itself or to other projects on the server.

## Acceptance checks
| ID | Check | How to prove | Status |
|---|---|---|---|
| A-01 | Each v1 source (Arbeitnow, Remotive, Working Nomads, Greenhouse, Lever, Ashby, Adzuna, eJobs, BestJobs) is parsed into the common job shape; duplicates across sources are stored once | `npm --prefix jobfeed test` (fixture tests per source + dedupe test); live: Settings > Collect runs on the server | pass (samples); live run pending |
| A-02 | Match rule: keyword in title or description, place matches (or remote and persona accepts remote), no exclude word | `node --test jobfeed/test/match.test.ts` | pass |
| A-03 | Editing a persona re-applies it to all stored jobs at once and deletes nothing | `node --test jobfeed/test/store.test.ts` | pass |
| A-04 | Page lists matched jobs with filters (text, keyword, place, source, age, view), New since last visit marker, description, Apply link to the original posting, Save/Hide/Applied kept per persona | `node jobfeed/scripts/screenshot.mjs` saves screenshots to `harness/evidence/T-05/`; API test for state per persona | pass |
| A-05 | Personas screen creates and edits personas; persona 1 is prefilled on first start | store test + screenshot of the Personas screen | pass |
| A-06 | A collect run starts at boot and every 2 hours; only jobs posted in the last 14 days are stored; jobs older than 45 days are removed unless saved or applied | `npm --prefix jobfeed test` (scheduler + prune tests) | pass |
| A-07 | Pasting an Adzuna key on the page switches Adzuna on | settings API test | pass |
| A-08 | Deployed on the server next to JobOps, reachable at `http://100.89.63.96:3011` over Tailscale, other projects untouched | `bash -n` + compose config, then the owner confirms the page loads | open |

## Decisions
| Date | Decision | Why |
|---|---|---|
| 2026-12-16 | Separate small app in `jobfeed/` (own container, own port 3011), not a page in JobOps. See `docs/adr/0001-separate-feed-app.md` | JobOps feels unreliable; the feed must not break with it. Owner (grill) |
| 2026-12-16 | Reachable over Tailscale only, private URL, no login. See `docs/adr/0002-tailscale-only.md` | No change to the shared Caddy setup. Owner (grill) |
| 2026-12-16 | v1 sources need no login: Arbeitnow, Remotive, Working Nomads, Greenhouse, Lever, Ashby, Adzuna (free key), eJobs, BestJobs. See `docs/adr/0003-no-login-sources.md` | Reliable and within site terms. Owner (grill) |
| 2026-12-16 | Personas edited on a Personas screen; keywords, exclude words, places and remote set per persona. Persona 1 starts prefilled (AI, logistics, freight forwarding, supply chain, SAP, Oracle, cloud; Romania, EU, UK, Switzerland, US, UAE; remote EMEA) | Owner (grill) |
| 2026-12-16 | Match rule as in A-02; persona edits apply at once to stored jobs; Save/Hide/Applied kept per persona | Owner (grill) |
| 2026-12-16 | Store jobs posted in the last 14 days; remove after 45 days unless saved or applied. Any language | Owner (grill) |
| 2026-12-16 | Run every 2 hours; deploy on Hetzner via the existing update timer; merge PRs when checks pass (standing rule 2026-12-11) | Owner (thread start + grill) |
| 2026-12-16 | Keep JobOps and its auto-apply running untouched | Owner (thread start) |
| 2026-12-16 | Deploy-script change (update.sh starts the feed) and a CI job for feed tests, merged without a separate card | Owner asked to build and deploy on the server (thread start 2026-12-16) and standing rule "merge PRs directly" (2026-12-11) |
| 2026-12-17 | Add Google Jobs via SerpApi (free key, once a day, at most 8 searches) for LinkedIn coverage; ADR 0003 amended | Owner said "ja" to a daily free Google Jobs run (2026-12-17) |
| 2026-12-16 | Feed API follows the repo contract `{ ok, data / error, meta.requestId }` and logs JSON lines | AGENTS.md standards |

## Open questions
- Adzuna key: owner registers at developer.adzuna.com. Default: Adzuna stays off until the key is pasted on the page.
- Exclude words: checked in the title only, so words like "driver" in a description ("key driver of growth") do not drop good jobs. Default: title only; change to title + description in one setting if wanted.
