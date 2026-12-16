# Architecture — Job Feed (`jobfeed/`)

JobOps (the rest of this repo) is unchanged; see `AGENTS.md` and the docs site for it.

## Stack
Node 22 with built-in TypeScript type stripping (erasable syntax only: no enums, no namespaces, no parameter
properties), `node:sqlite`, `fetch`, `node:http`, `node:test`. No npm dependencies, no build step.

## Folders
- `jobfeed/src/types.ts` — Job, Persona, Source shapes.
- `jobfeed/src/text.ts` — HTML to plain text, normalising, dedupe key.
- `jobfeed/src/places.ts` — region expansion (EU, EMEA, US states, UAE cities) and place matching.
- `jobfeed/src/match.ts` — the persona match rule.
- `jobfeed/src/store.ts` — SQLite schema and queries (jobs, personas, job_state, matches, settings, runs).
- `jobfeed/src/sources/*.ts` — one file per source: `fetch<Name>(ctx)` + pure `parse<Name>(json)`.
- `jobfeed/src/collect.ts` — one collect run: all sources in turn, 14-day filter, dedupe, prune, rematch.
- `jobfeed/src/server.ts` — HTTP API + static page + 2-hour scheduler. Entry point.
- `jobfeed/public/` — `index.html`, `app.js`, `style.css` (vanilla, no framework).
- `jobfeed/test/` — `node --test` tests with saved source samples in `test/fixtures/`.
- `deploy/jobfeed/compose.yml` — container definition; `deploy/hetzner/update.sh` starts/restarts it.

## Data flow
Scheduler -> collect run -> each source fetch -> parse -> upsert jobs (dedupe) -> prune -> recompute matches
for every persona. Page -> `/api/jobs?persona=..` reads matches joined with jobs and per-persona state.
Persona save -> recompute that persona's matches at once.

## Verify
`node --test jobfeed/test/` and `node --check` via the tests; `node jobfeed/scripts/screenshot.mjs` for the page.
