# Tasks — JobOps / Job Feed

Status: `todo` | `doing` | `done` | `blocked` | `superseded by T-xx` (closed; T-xx does the work).
A task is ready when its status is `todo` and every task in `depends` is `done`.
Tasks with no shared `owns` files can run in parallel.
`depends` names the output each earlier task gives this one: `T-02 (the User type in models.ts)`.
`risk: wide (<why>)` for shared utilities, auth, schemas, public APIs and hot spots; else `normal`.

## T-01 Store, places and match rule
- status: done
- depends: —
- risk: wide (schema every other task reads)
- owns: jobfeed/src/types.ts, jobfeed/src/text.ts, jobfeed/src/places.ts, jobfeed/src/match.ts, jobfeed/src/store.ts, jobfeed/test/match.test.ts, jobfeed/test/store.test.ts
- proves: A-02, A-03, A-05 (prefill), A-06 (prune)
- check: `node --test jobfeed/test/match.test.ts jobfeed/test/store.test.ts`

## T-02 Sources and collect run
- status: done (live sources unproven in sandbox; checked on first server run)
- depends: T-01 (Store API and Job type in store.ts / types.ts)
- risk: normal
- owns: jobfeed/src/sources/, jobfeed/src/collect.ts, jobfeed/test/sources.test.ts, jobfeed/test/collect.test.ts, jobfeed/test/fixtures/
- proves: A-01, A-06 (14-day filter), A-07 (Adzuna on with key)
- check: `node --test jobfeed/test/sources.test.ts jobfeed/test/collect.test.ts`

## T-03 Server, API and scheduler
- status: done
- depends: T-01 (Store API), T-02 (runCollect in collect.ts)
- risk: normal
- owns: jobfeed/src/server.ts, jobfeed/test/server.test.ts
- proves: A-04 (state per persona via API), A-06 (boot + 2-hour schedule), A-07 (settings API)
- check: `node --test jobfeed/test/server.test.ts`

## T-04 Page: feed, personas, settings
- status: done
- depends: T-03 (the /api routes in server.ts)
- risk: normal
- owns: jobfeed/public/, jobfeed/scripts/screenshot.mjs
- proves: A-04, A-05
- check: `node jobfeed/scripts/screenshot.mjs` exits 0 and saves feed, personas, settings and phone screenshots to `harness/evidence/T-04/`

## T-05 Deploy beside JobOps
- status: blocked (waiting for the owner to open the page on the server)
- depends: T-03 (server entry point and PORT/DATA_DIR env)
- risk: wide (deploy script on the shared server)
- owns: deploy/jobfeed/, deploy/hetzner/update.sh, deploy/hetzner/README.md, jobfeed/README.md
- proves: A-08
- check: `bash -n deploy/hetzner/update.sh`; `docker compose -f deploy/jobfeed/compose.yml config` (or YAML parse); after merge the owner opens `http://100.89.63.96:3011`
