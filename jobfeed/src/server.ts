import { randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { readFile } from "node:fs/promises";
import {
  createServer as createHttpServer,
  type IncomingMessage,
  type Server,
  type ServerResponse,
} from "node:http";
import { extname, join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { type CollectOptions, isCollecting, runCollect } from "./collect.ts";
import { MAX_GOOGLE_SEARCHES } from "./sources/google.ts";
import { type JobQuery, Store } from "./store.ts";
import type { PersonaInput, Settings } from "./types.ts";

export const RUN_EVERY_MS = 2 * 3_600_000;
const PUBLIC_DIR = resolve(
  fileURLToPath(new URL("../public/", import.meta.url)),
);
const TYPES: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml",
};

const CODES: Record<number, string> = {
  400: "INVALID_REQUEST",
  404: "NOT_FOUND",
  405: "INVALID_REQUEST",
  413: "INVALID_REQUEST",
  500: "INTERNAL_ERROR",
};

class HttpError extends Error {
  status: number;
  constructor(status: number, message: string) {
    super(message);
    this.status = status;
  }
}

/** One JSON log line per event (repo logging rule: structured, with requestId). */
export function log(
  level: "info" | "error",
  msg: string,
  fields: Record<string, unknown> = {},
): void {
  const line = JSON.stringify({
    t: new Date().toISOString(),
    level,
    app: "jobfeed",
    msg,
    ...fields,
  });
  if (level === "error") process.stderr.write(`${line}\n`);
  else process.stdout.write(`${line}\n`);
}

/** Repo API contract: `{ ok: true, data, meta }` / `{ ok: false, error: { code, message }, meta }`. */
function send(res: ServerResponse, status: number, data: unknown): void {
  const requestId = String(res.getHeader("x-request-id") ?? "");
  const body =
    status < 400
      ? { ok: true, data, meta: { requestId } }
      : {
          ok: false,
          error: {
            code: CODES[status] ?? "INTERNAL_ERROR",
            message: String(data),
          },
          meta: { requestId },
        };
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
  });
  res.end(JSON.stringify(body));
}

async function readBody(
  req: IncomingMessage,
): Promise<Record<string, unknown>> {
  let size = 0;
  const chunks: Buffer[] = [];
  for await (const chunk of req) {
    size += (chunk as Buffer).length;
    if (size > 200_000) throw new HttpError(413, "body too large");
    chunks.push(chunk as Buffer);
  }
  if (chunks.length === 0) return {};
  try {
    const v = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    if (v && typeof v === "object" && !Array.isArray(v)) return v;
  } catch {
    // fall through
  }
  throw new HttpError(400, "body must be a JSON object");
}

function strList(v: unknown, field: string): string[] {
  const raw =
    typeof v === "string" ? v.split(/[,\n]/) : Array.isArray(v) ? v : null;
  if (!raw) throw new HttpError(400, `${field} must be a list`);
  const out = [...new Set(raw.map((x) => String(x).trim()).filter(Boolean))];
  if (out.length > 200)
    throw new HttpError(400, `${field}: at most 200 entries`);
  return out.map((x) => x.slice(0, 120));
}

export function parsePersona(body: Record<string, unknown>): PersonaInput {
  const name = String(body.name ?? "")
    .trim()
    .slice(0, 80);
  if (!name) throw new HttpError(400, "name is required");
  const keywords = strList(body.keywords ?? [], "keywords");
  if (keywords.length === 0)
    throw new HttpError(400, "add at least one keyword");
  return {
    name,
    keywords,
    excludes: strList(body.excludes ?? [], "excludes"),
    places: strList(body.places ?? [], "places"),
    remote: body.remote === true || body.remote === "true",
  };
}

function publicSettings(s: Settings) {
  return {
    ...s,
    adzunaAppKey: "",
    adzunaKeySet: Boolean(s.adzunaAppKey),
    serpapiKey: "",
    serpapiKeySet: Boolean(s.serpapiKey),
  };
}

export interface AppOptions {
  collect?: CollectOptions;
  /** Next scheduled run, for the status line. */
  nextRunAt?: () => string | null;
}

export function createApp(store: Store, opts: AppOptions = {}): Server {
  const personaId = (v: string | null) => {
    const id = Number(v);
    if (!Number.isInteger(id) || !store.getPersona(id))
      throw new HttpError(404, "unknown persona");
    return id;
  };

  async function api(
    req: IncomingMessage,
    res: ServerResponse,
    url: URL,
  ): Promise<void> {
    const method = req.method ?? "GET";
    const path = url.pathname;
    const personaMatch = path.match(/^\/api\/personas\/(\d+)$/);

    if (path === "/api/personas" && method === "GET")
      return send(res, 200, store.listPersonas());
    if (path === "/api/personas" && method === "POST")
      return send(
        res,
        201,
        store.createPersona(parsePersona(await readBody(req))),
      );
    if (personaMatch && method === "PUT") {
      const p = store.updatePersona(
        Number(personaMatch[1]),
        parsePersona(await readBody(req)),
      );
      if (!p) throw new HttpError(404, "unknown persona");
      return send(res, 200, p);
    }
    if (personaMatch && method === "DELETE") {
      if (store.listPersonas().length <= 1)
        throw new HttpError(400, "keep at least one persona");
      if (!store.deletePersona(Number(personaMatch[1])))
        throw new HttpError(404, "unknown persona");
      return send(res, 200, { ok: true });
    }

    if (path === "/api/jobs" && method === "GET") {
      const q = url.searchParams;
      const view = q.get("view") ?? "all";
      const query: JobQuery = {
        personaId: personaId(q.get("persona")),
        view: (["all", "saved", "applied", "hidden"].includes(view)
          ? view
          : "all") as JobQuery["view"],
        q: q.get("q")?.trim() || undefined,
        keyword: q.get("keyword") || undefined,
        place: q.get("place")?.trim() || undefined,
        source: q.get("source") || undefined,
        days: Number(q.get("days")) || undefined,
        since: q.get("since") || undefined,
        limit: Number(q.get("limit")) || 50,
        offset: Number(q.get("offset")) || 0,
      };
      return send(res, 200, store.listJobs(query));
    }
    if (path === "/api/facets" && method === "GET")
      return send(
        res,
        200,
        store.facets(personaId(url.searchParams.get("persona"))),
      );
    if (path === "/api/jobs/state" && method === "POST") {
      const body = await readBody(req);
      const pid = personaId(String(body.personaId));
      const jobId = String(body.jobId ?? "");
      if (!store.getJob(jobId)) throw new HttpError(404, "unknown job");
      const patch: Record<string, boolean> = {};
      for (const k of ["saved", "hidden", "applied"])
        if (typeof body[k] === "boolean") patch[k] = body[k] as boolean;
      return send(res, 200, store.setState(pid, jobId, patch));
    }

    if (path === "/api/settings" && method === "GET")
      return send(res, 200, publicSettings(store.getSettings()));
    if (path === "/api/settings" && method === "PUT") {
      const body = await readBody(req);
      const patch: Partial<Settings> = {};
      if (typeof body.adzunaAppId === "string")
        patch.adzunaAppId = body.adzunaAppId.trim();
      // An empty key field means "keep the saved key"; clearAdzuna removes it.
      if (typeof body.adzunaAppKey === "string" && body.adzunaAppKey.trim())
        patch.adzunaAppKey = body.adzunaAppKey.trim();
      if (body.clearAdzuna === true)
        Object.assign(patch, { adzunaAppId: "", adzunaAppKey: "" });
      if (typeof body.serpapiKey === "string" && body.serpapiKey.trim())
        patch.serpapiKey = body.serpapiKey.trim();
      if (body.clearSerpapi === true) patch.serpapiKey = "";
      if (body.googleJobsSearches !== undefined) {
        const raw =
          typeof body.googleJobsSearches === "string"
            ? body.googleJobsSearches.split("\n")
            : Array.isArray(body.googleJobsSearches)
              ? body.googleJobsSearches.map(String)
              : null;
        if (!raw) throw new HttpError(400, "googleJobsSearches must be lines");
        const lines = raw.map((l) => l.trim()).filter(Boolean);
        if (lines.length > MAX_GOOGLE_SEARCHES)
          throw new HttpError(
            400,
            `at most ${MAX_GOOGLE_SEARCHES} Google Jobs searches a day (free plan: 250 a month)`,
          );
        patch.googleJobsSearches = lines.map((l) => l.slice(0, 200));
      }
      for (const k of [
        "greenhouseBoards",
        "leverCompanies",
        "ashbyBoards",
      ] as const) {
        if (body[k] !== undefined)
          patch[k] = strList(body[k], k).map((x) => x.toLowerCase());
      }
      return send(res, 200, publicSettings(store.saveSettings(patch)));
    }

    if (path === "/api/run" && method === "POST") {
      const already = isCollecting();
      runCollect(store, { ...opts.collect, force: true }).catch((err) =>
        log("error", "run failed", { error: (err as Error).message }),
      );
      return send(res, 202, { started: !already, running: true });
    }
    if (path === "/api/status" && method === "GET") {
      return send(res, 200, {
        collecting: isCollecting(),
        jobs: store.countJobs(),
        lastRuns: store.lastRuns(),
        nextRunAt: opts.nextRunAt?.() ?? null,
      });
    }
    throw new HttpError(404, "not found");
  }

  async function staticFile(res: ServerResponse, path: string): Promise<void> {
    const name = path === "/" ? "index.html" : path.slice(1);
    const file = resolve(PUBLIC_DIR, name);
    if (!file.startsWith(PUBLIC_DIR) || !TYPES[extname(file)])
      throw new HttpError(404, "not found");
    let body: Buffer;
    try {
      body = await readFile(file);
    } catch {
      throw new HttpError(404, "not found");
    }
    res.writeHead(200, {
      "Content-Type": TYPES[extname(file)] as string,
      "Cache-Control": "no-cache",
      "X-Content-Type-Options": "nosniff",
      "Referrer-Policy": "no-referrer",
    });
    res.end(body);
  }

  return createHttpServer(async (req, res) => {
    const url = new URL(req.url ?? "/", "http://localhost");
    const inbound = req.headers["x-request-id"];
    const requestId =
      typeof inbound === "string" && /^[\w.-]{1,100}$/.test(inbound)
        ? inbound
        : randomUUID();
    res.setHeader("x-request-id", requestId);
    try {
      if (url.pathname === "/healthz") return send(res, 200, { ok: true });
      if (url.pathname.startsWith("/api/")) return await api(req, res, url);
      if (req.method !== "GET") throw new HttpError(405, "method not allowed");
      return await staticFile(res, url.pathname);
    } catch (err) {
      const status = err instanceof HttpError ? err.status : 500;
      if (status === 500)
        log("error", "request failed", {
          requestId,
          route: url.pathname,
          error: (err as Error).message,
        });
      send(
        res,
        status,
        err instanceof HttpError ? err.message : "server error",
      );
    }
  });
}

/** Run at boot (after a short pause) and then every 2 hours (A-06). */
export function startScheduler(
  run: () => Promise<unknown>,
  opts: { everyMs?: number; firstDelayMs?: number } = {},
) {
  const every = opts.everyMs ?? RUN_EVERY_MS;
  let next = Date.now() + (opts.firstDelayMs ?? 20_000);
  const tick = () => {
    next = Date.now() + every;
    run().catch((err) =>
      log("error", "run failed", { error: (err as Error).message }),
    );
  };
  const first = setTimeout(() => {
    tick();
    interval = setInterval(tick, every);
  }, opts.firstDelayMs ?? 20_000);
  let interval: ReturnType<typeof setInterval> | undefined;
  return {
    nextRunAt: () => new Date(next).toISOString(),
    stop: () => {
      clearTimeout(first);
      if (interval) clearInterval(interval);
    },
  };
}

function main(): void {
  const dataDir =
    process.env.DATA_DIR ??
    resolve(fileURLToPath(new URL("../data/", import.meta.url)));
  mkdirSync(dataDir, { recursive: true });
  const store = new Store(join(dataDir, "jobfeed.db"));
  store.ensureDefaultPersona();
  const runLog = (m: string) => log("info", m);
  // JOBFEED_NO_SCHEDULER=1 is for screenshots and local tries only.
  const scheduler =
    process.env.JOBFEED_NO_SCHEDULER === "1"
      ? { nextRunAt: () => null }
      : startScheduler(() => runCollect(store, { log: runLog }));
  const port = Number(process.env.PORT ?? 3011);
  createApp(store, {
    collect: { log: runLog },
    nextRunAt: scheduler.nextRunAt,
  }).listen(port, "0.0.0.0", () => {
    log("info", "listening", { port, dataDir });
  });
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
)
  main();
