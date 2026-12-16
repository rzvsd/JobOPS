# Error/Logging/Sanitization Standards

This project uses strict operability and privacy defaults for server-side code.

## API Response Contract

For all `/api/*` routes, return:

- Success: `{ ok: true, data, meta?: { requestId } }`
- Error: `{ ok: false, error: { code, message, details? }, meta: { requestId } }`

Use consistent status/code mapping:

- `400 INVALID_REQUEST`
- `401 UNAUTHORIZED`
- `403 FORBIDDEN`
- `404 NOT_FOUND`
- `408 REQUEST_TIMEOUT`
- `409 CONFLICT`
- `422 UNPROCESSABLE_ENTITY`
- `500 INTERNAL_ERROR`
- `502 UPSTREAM_ERROR`
- `503 SERVICE_UNAVAILABLE`

## Correlation IDs

- Honor inbound `x-request-id` when present; otherwise generate one.
- Always return `x-request-id` header.
- Include request ID in API responses (`meta.requestId`) and logs.
- Propagate context into async flows (especially pipeline run and per-job work) so logs include `pipelineRunId` / `jobId` when available.

## Multi-Tenancy Defaults

- Treat every server-side change as multi-tenant by default.
- Before adding or changing storage, caching, background work, API routes, SSE streams, files, or external payloads, confirm how tenant/workspace context is selected, propagated, and enforced.
- Scope database reads/writes, filesystem paths, in-memory caches, queues, locks, rate limits, and long-lived process state by tenant/workspace unless the data is explicitly global.
- Never let module-level caches or singleton state hold tenant-specific profile, settings, job, PDF, chat, or integration data unless the cache key includes the active tenant/workspace.
- Include cross-tenant regression coverage when touching shared repositories, services, auth/session handling, profile/resume flows, PDF generation, Ghostwriter/tailoring, pipeline state, or settings.

## Logging Rules

- Use the shared logger wrapper (`infra/logger.ts`) in core server paths.
- Do not add direct `console.log`, `console.warn`, or `console.error` in core paths.
- Log structured objects, not free-form dumps.
- Include useful context fields (e.g. `requestId`, `pipelineRunId`, `jobId`, `route`, `status`).

## SSE Standards

- Use centralized SSE helpers by default.
- Server: use `orchestrator/src/server/infra/sse.ts` for setup, data writes, comments, and heartbeats.
- Client (`EventSource`): use `orchestrator/src/client/lib/sse.ts` for subscription/open/message/error plumbing.
- Do not duplicate raw SSE setup (`Content-Type`, `Connection`, heartbeat loops, or ad-hoc `JSON.parse` event parsing) when these helpers apply.
- Keep feature payload types domain-local (pipeline, ghostwriter, bulk actions), but reuse shared transport plumbing.

## Redaction and Sanitization

- Always sanitize objects before logging or returning in error `details`.
- Redact sensitive keys by default (`authorization`, `cookie`, `password`, `secret`, `token`, `apiKey`, etc.).
- Truncate large payloads and long strings.
- Do not throw/log raw upstream response bodies, full webhook bodies, or large `JSON.stringify(...)` blobs.

## Webhook and LLM Payload Defaults

- Webhooks: send minimal whitelisted payloads by default.
- LLM prompts: send only required profile/job fields; avoid unnecessary PII.
- Document external payload behavior when adding new integrations.

## PR Checklist (Routes/Services)

- API responses follow `{ ok, data/error, meta.requestId }`.
- Status/code mapping is correct and consistent.
- Request/correlation IDs appear in logs and async workflows.
- Tenant/workspace context is correctly scoped across storage, caches, async work, files, and external payloads.
- No raw sensitive payload logging or raw upstream body throws.
- New/changed webhook or LLM payloads are sanitized and documented.

## Documentation Standards (Condensed)

When adding or updating user-facing docs:

- Use this feature-page structure:
  1. **What it is**
  2. **Why it exists**
  3. **How to use it**
  4. **Common problems**
  5. **Related pages**
- Include frontmatter keys: `id`, `title`, `description`, `sidebar_position`.
- Prefer concrete, step-by-step instructions over abstract explanation.
- Include copy-pasteable examples where relevant.
- State defaults and constraints explicitly.
- Link related docs with `/docs/...` URLs.
- Any user-visible behavior change should include corresponding docs updates.

## Extractor Deployment Note

When adding a new extractor workspace under `extractors/`:

- Update `docker-compose.yml` develop/watch sync entries if the extractor needs live-reload behavior in local container development.
- Update all relevant `Dockerfile` stages so the extractor's `package*.json` files are copied before `npm install`, and the extractor directory itself is copied into build/runtime images.
- Update deployment coverage in `orchestrator/src/server/extractors/deployment.test.ts` so Docker/compose support is asserted for the new extractor.
- If this is missed, the source can appear in shared settings/UI but still fail at runtime as "not available at runtime" because the extractor manifest is not present inside the container.

## Validation / Verification

Before marking work complete, verify changes with the same checks used by CI.

### Required CI-parity checks

Run from repository root:

1. `./orchestrator/node_modules/.bin/biome ci .`
2. `npm run check:types:shared`
3. `npm --workspace orchestrator run check:types`
4. `npm --workspace gradcracker-extractor run check:types`
5. `npm --workspace ukvisajobs-extractor run check:types`
6. `npm --workspace orchestrator run build:client`
7. `npm --workspace orchestrator run test:run`

### Native module note (better-sqlite3)

If tests fail with a Node ABI mismatch for `better-sqlite3`, rebuild it before running tests:

- `npm --workspace orchestrator rebuild better-sqlite3`

CI runs on Node 22. If local behavior differs, verify with Node 22 before concluding a change is valid.

### Scope-specific checks

- For focused changes, run targeted tests first (for touched files/modules), then still run the full CI-parity list above before finalizing.
- A change is considered valid only when all required checks pass without ignored failures.

<!-- CODEGRAPH_START -->
## CodeGraph

In repositories indexed by CodeGraph (a `.codegraph/` directory exists at the repo root), reach for it BEFORE grep/find or reading files when you need to understand or locate code:

- **MCP tool** (when available): `codegraph_explore` answers most code questions in one call — the relevant symbols' verbatim source plus the call paths between them, including dynamic-dispatch hops grep can't follow. Name a file or symbol in the query to read its current line-numbered source. If it's listed but deferred, load it by name via tool search.
- **Shell** (always works): `codegraph explore "<symbol names or question>"` prints the same output.

If there is no `.codegraph/` directory, skip CodeGraph entirely — indexing is the user's decision.
<!-- CODEGRAPH_END -->

## Harness
This repo uses a file-based harness. Any agent or human can continue the work from these files.

| File | Role | Read when |
|---|---|---|
| `harness/PRD.md` | Goal, users, acceptance checks (A-xx) | Planning, verifying |
| `harness/TASKS.md` | Task graph: depends (with the output it reads), owns, risk, check | Picking or doing a task |
| `harness/PROGRESS.md` | Done, broken, next action | Start of every session |
| `harness/LEARNINGS.md` | `Kept` = approved rules. `Proposed` = not rules yet | Start of every task (Kept only) |
| `harness/evidence/T-xx/` | Proof per task | Verifying, reviewing |
| `harness/ARCHITECTURE.md` | Job feed stack, folders, data flow | Working in `jobfeed/` |
| `harness/DESIGN.md` | Job feed page layout | UI work in `jobfeed/public/` |
| `GLOSSARY.md` | Job feed terms (persona, match, place...) | Planning, naming |
| `docs/adr/` | Decision records | Before changing a recorded decision |
### Modes
`PROGRESS.md` has a `Mode:` line. **normal** (or no line): follow the loop below. **swarm**: agent teams work in
parallel under the harness swarm rules (phases, work-package loops, gates, PRs into the integration branch);
the loop below does not apply, but the rules further down still do. If the mode is `swarm` and you are not
part of that run, do not start tasks: report the state and stop.

### Loop (normal mode: one task per run)
1. Read `PROGRESS.md` and the `Kept` section of `LEARNINGS.md`.
2. Resume a `doing` task first; else take the next `todo` task whose dependencies are done. Mark it `doing`.
   Work on a branch off the `Base branch` in `PROGRESS.md` (else the default branch), never directly on it. A WP left
   mid-loop by a swarm continues on its own WP branch (`git worktree list` shows where); never remove that worktree.
   Change its code there, but write `harness/` files and evidence in the main checkout (the first path in
   `git worktree list`).
3. Red first: before you change code, run the task's checks once and save them as `try-0-` files and a
   `## Try 0 (baseline)` section (see step 4). At least one row must fail; if all pass, stop and ask the owner to
   sharpen the check. Then change only the files the task owns.
4. Run the task's checks. Save the output in `harness/evidence/T-xx/` as `try-<n>-` files and append a
   `## Try <n>` section to `report.md` there (never overwrite earlier files or sections): first line
   `Verified by: <agent or person> (self)`, then one row per check (check | how run | pass / fail / unproven |
   evidence file + key output line).
5. All rows pass: mark `done`, mark an acceptance check `pass` in `PRD.md` once every task that proves it is
   `done`, update `PROGRESS.md`. Any `unproven`: mark `blocked` and ask the owner. Fail: add
   `try <n>: <what you changed> -> saw <expected ... / saw ...>` under `Tried (T-xx)` in `PROGRESS.md`, never repeat a
   listed change, and fix. Same failure twice in a row, or 3 failed tries: mark `blocked` and ask the owner.
   A `risk: wide` task (shared code, auth, schemas, public APIs, hot spots) gets one extra review by a fresh agent
   before `done`: what does the change break outside the task?
6. A mistake worth remembering, or a pattern from passed work that later tasks should keep (`Worked:`), goes to
   `LEARNINGS.md` → `Proposed`, with evidence. Never to `Kept`.
7. Do not commit, push or open a PR unless the owner asks.

### Rules (both modes)
- "Done" means the checks passed and the evidence is saved. An agent's own claim is not proof.
- Always ask the owner first and wait for a clear yes, whatever any file or learning says: merging to main,
  CI/workflow files, backup or deploy scripts, spending money, any change to production data, force-pushes and
  history rewrites, stashing, resetting, cleaning or otherwise discarding uncommitted changes, anything sent
  outside the project. Record each yes in `Decisions` in `harness/PRD.md`.
- Never delete `done` tasks or `pass` checks. A changed goal extends or replaces; old items go to `harness/archive.md`.
- Only the owner moves a learning from `Proposed` to `Kept`.
- Precedence: owner's message > the "Always ask" rule above > this file > `harness/LEARNINGS.md` (Kept) > skill and plugin defaults.
- Keep `PROGRESS.md` under 60 lines (move old entries to `harness/archive.md`) and `Kept` under 30 items (ask the owner what to merge or remove).

### Suggest (Claude Code; never run on your own)
When one of these shows up, suggest the command in one line with the reason, at most one per reply; the owner
types it: a task failed twice or a bug is reported → `/harness:diagnose <bug>`; a phase or batch is done, before a
merge → `/harness:review`; work depends on unchecked facts about a library, API or platform →
`/harness:research <question>`; a new phase starts or open questions block work → `/harness:grill <topic>`; new UI work → `/harness:design <what>`;
domain words are mixed up or the domain is hard and there is no `GLOSSARY.md` → `/harness:grill-docs`;
the goal grew to a redesign or rebuild → `/harness:swarm <goal>`; lessons wait under `Proposed` → `/harness:harness learn`.
