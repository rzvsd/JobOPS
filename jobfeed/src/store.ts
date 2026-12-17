import { DatabaseSync } from "node:sqlite";
import { compilePersona, matchJob } from "./match.ts";
import { clip, dedupeKey } from "./text.ts";
import type {
  Job,
  JobInput,
  JobState,
  Persona,
  PersonaInput,
  RunRecord,
  Settings,
} from "./types.ts";

const DAY = 86_400_000;
export const KEEP_DAYS = 45;

/** Persona 1 as agreed in the grill (2026-12-16). The owner edits it on the Personas screen. */
export const DEFAULT_PERSONA: PersonaInput = {
  name: "Razvan",
  keywords: [
    "AI",
    "artificial intelligence",
    "logistics",
    "freight forwarding",
    "freight forwarder",
    "forwarding",
    "supply chain",
    "SAP",
    "Oracle",
    "cloud",
  ],
  excludes: [
    "driver",
    "warehouse operative",
    "forklift",
    "intern",
    "internship",
  ],
  places: [
    "Romania",
    "Spain",
    "EU",
    "UK",
    "Switzerland",
    "US",
    "UAE",
    "remote EMEA",
  ],
  remote: true,
};

export const DEFAULT_SETTINGS: Settings = {
  adzunaAppId: "",
  adzunaAppKey: "",
  serpapiKey: "",
  // 6 searches a day = about 186 a month, inside SerpApi's free 250.
  googleJobsSearches: [
    'AI OR logistics OR "supply chain" @ Romania',
    '"freight forwarding" OR logistics OR AI @ United Arab Emirates',
    "AI OR SAP OR Oracle OR logistics @ Germany",
    'logistics OR "supply chain" OR AI @ United Kingdom',
    "AI OR cloud OR logistics @ United States",
    "logistics OR SAP OR AI @ Spain",
  ],
  greenhouseBoards: [
    "anthropic",
    "databricks",
    "scaleai",
    "flexport",
    "samsara",
    "gitlab",
    "cloudflare",
    "datadog",
  ],
  leverCompanies: ["palantir", "mistral", "shieldai"],
  ashbyBoards: ["openai", "cohere", "elevenlabs", "perplexity", "deepl"],
};

const SCHEMA = `
CREATE TABLE IF NOT EXISTS jobs (
  id TEXT PRIMARY KEY,
  source TEXT NOT NULL,
  source_id TEXT NOT NULL,
  dedupe_key TEXT NOT NULL UNIQUE,
  title TEXT NOT NULL,
  company TEXT NOT NULL,
  location TEXT NOT NULL,
  remote INTEGER NOT NULL,
  url TEXT NOT NULL,
  description TEXT NOT NULL,
  posted_at TEXT NOT NULL,
  country_hint TEXT,
  first_seen_at TEXT NOT NULL,
  last_seen_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS jobs_posted ON jobs(posted_at);
CREATE TABLE IF NOT EXISTS personas (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  name TEXT NOT NULL,
  keywords TEXT NOT NULL,
  excludes TEXT NOT NULL,
  places TEXT NOT NULL,
  remote INTEGER NOT NULL,
  updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS job_state (
  persona_id INTEGER NOT NULL,
  job_id TEXT NOT NULL,
  saved INTEGER NOT NULL DEFAULT 0,
  hidden INTEGER NOT NULL DEFAULT 0,
  applied INTEGER NOT NULL DEFAULT 0,
  updated_at TEXT NOT NULL,
  PRIMARY KEY (persona_id, job_id)
);
CREATE TABLE IF NOT EXISTS matches (
  persona_id INTEGER NOT NULL,
  job_id TEXT NOT NULL,
  keywords TEXT NOT NULL,
  PRIMARY KEY (persona_id, job_id)
);
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS runs (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  started_at TEXT NOT NULL,
  finished_at TEXT,
  source TEXT NOT NULL,
  fetched INTEGER NOT NULL DEFAULT 0,
  added INTEGER NOT NULL DEFAULT 0,
  error TEXT
);
`;

type Row = Record<string, unknown>;

function rowToJob(r: Row): Job {
  return {
    id: String(r.id),
    source: String(r.source),
    sourceId: String(r.source_id),
    title: String(r.title),
    company: String(r.company),
    location: String(r.location),
    remote: Number(r.remote) === 1,
    url: String(r.url),
    description: String(r.description),
    postedAt: String(r.posted_at),
    countryHint: r.country_hint ? String(r.country_hint) : undefined,
    firstSeenAt: String(r.first_seen_at),
    lastSeenAt: String(r.last_seen_at),
  };
}

function rowToPersona(r: Row): Persona {
  return {
    id: Number(r.id),
    name: String(r.name),
    keywords: JSON.parse(String(r.keywords)),
    excludes: JSON.parse(String(r.excludes)),
    places: JSON.parse(String(r.places)),
    remote: Number(r.remote) === 1,
    updatedAt: String(r.updated_at),
  };
}

export interface JobQuery {
  personaId: number;
  view?: "all" | "saved" | "applied" | "hidden";
  q?: string;
  keyword?: string;
  place?: string;
  source?: string;
  days?: number;
  since?: string;
  limit?: number;
  offset?: number;
  now?: Date;
}

export interface ListedJob extends Job, JobState {
  matched: string[];
}

export class Store {
  db: DatabaseSync;

  constructor(path: string) {
    this.db = new DatabaseSync(path);
    this.db.exec("PRAGMA journal_mode = WAL; PRAGMA foreign_keys = ON;");
    this.db.exec(SCHEMA);
  }

  close(): void {
    this.db.close();
  }

  tx<T>(fn: () => T): T {
    this.db.exec("BEGIN");
    try {
      const out = fn();
      this.db.exec("COMMIT");
      return out;
    } catch (err) {
      this.db.exec("ROLLBACK");
      throw err;
    }
  }

  // ---- personas ----

  /** Create persona 1 on the very first start (A-05). */
  ensureDefaultPersona(now = new Date()): void {
    const n = Number(
      (this.db.prepare("SELECT COUNT(*) AS n FROM personas").get() as Row).n,
    );
    if (n === 0) this.createPersona(DEFAULT_PERSONA, now);
  }

  listPersonas(): Persona[] {
    return (
      this.db.prepare("SELECT * FROM personas ORDER BY id").all() as Row[]
    ).map(rowToPersona);
  }

  getPersona(id: number): Persona | null {
    const r = this.db.prepare("SELECT * FROM personas WHERE id = ?").get(id) as
      | Row
      | undefined;
    return r ? rowToPersona(r) : null;
  }

  createPersona(p: PersonaInput, now = new Date()): Persona {
    const r = this.db
      .prepare(
        "INSERT INTO personas (name, keywords, excludes, places, remote, updated_at) VALUES (?, ?, ?, ?, ?, ?)",
      )
      .run(
        p.name,
        JSON.stringify(p.keywords),
        JSON.stringify(p.excludes),
        JSON.stringify(p.places),
        p.remote ? 1 : 0,
        now.toISOString(),
      );
    const id = Number(r.lastInsertRowid);
    this.rematch(id);
    return this.getPersona(id) as Persona;
  }

  /** Save a persona and re-apply it to every stored job at once (A-03). Deletes no job. */
  updatePersona(id: number, p: PersonaInput, now = new Date()): Persona | null {
    const r = this.db
      .prepare(
        "UPDATE personas SET name = ?, keywords = ?, excludes = ?, places = ?, remote = ?, updated_at = ? WHERE id = ?",
      )
      .run(
        p.name,
        JSON.stringify(p.keywords),
        JSON.stringify(p.excludes),
        JSON.stringify(p.places),
        p.remote ? 1 : 0,
        now.toISOString(),
        id,
      );
    if (Number(r.changes) === 0) return null;
    this.rematch(id);
    return this.getPersona(id);
  }

  deletePersona(id: number): boolean {
    return this.tx(() => {
      this.db.prepare("DELETE FROM matches WHERE persona_id = ?").run(id);
      this.db.prepare("DELETE FROM job_state WHERE persona_id = ?").run(id);
      return (
        Number(
          this.db.prepare("DELETE FROM personas WHERE id = ?").run(id).changes,
        ) > 0
      );
    });
  }

  // ---- jobs ----

  /** Insert a new job, or note that an existing one (same id or same company+title+place) was seen again. */
  upsertJob(input: JobInput, now = new Date()): "added" | "seen" {
    const id = `${input.source}:${input.sourceId}`;
    const ts = now.toISOString();
    const key = dedupeKey(input.company, input.title, input.location);
    const existing = this.db
      .prepare("SELECT id FROM jobs WHERE id = ? OR dedupe_key = ?")
      .get(id, key) as Row | undefined;
    if (existing) {
      this.db
        .prepare("UPDATE jobs SET last_seen_at = ? WHERE id = ?")
        .run(ts, String(existing.id));
      return "seen";
    }
    this.db
      .prepare(
        `INSERT INTO jobs (id, source, source_id, dedupe_key, title, company, location, remote, url, description,
          posted_at, country_hint, first_seen_at, last_seen_at) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      )
      .run(
        id,
        input.source,
        input.sourceId,
        key,
        clip(input.title, 300),
        clip(input.company, 200),
        clip(input.location, 300),
        input.remote ? 1 : 0,
        input.url,
        clip(input.description, 12_000),
        input.postedAt,
        input.countryHint ?? null,
        ts,
        ts,
      );
    return "added";
  }

  /** The stored copy of this job (same id, or same company+title+place), if any. */
  findStored(input: JobInput): { id: string; description: string } | null {
    const id = `${input.source}:${input.sourceId}`;
    const key = dedupeKey(input.company, input.title, input.location);
    const r = this.db
      .prepare(
        "SELECT id, description FROM jobs WHERE id = ? OR dedupe_key = ?",
      )
      .get(id, key) as Row | undefined;
    return r ? { id: String(r.id), description: String(r.description) } : null;
  }

  /** Save a description found later (job pages fetched on a later run). */
  updateDetails(id: string, description: string, remote: boolean): void {
    this.db
      .prepare(
        "UPDATE jobs SET description = ?, remote = MAX(remote, ?) WHERE id = ?",
      )
      .run(clip(description, 12_000), remote ? 1 : 0, id);
  }

  lastRunStart(source: string): string | null {
    const r = this.db
      .prepare("SELECT MAX(started_at) AS t FROM runs WHERE source = ?")
      .get(source) as Row | undefined;
    return r?.t ? String(r.t) : null;
  }

  getJob(id: string): Job | null {
    const r = this.db.prepare("SELECT * FROM jobs WHERE id = ?").get(id) as
      | Row
      | undefined;
    return r ? rowToJob(r) : null;
  }

  countJobs(): number {
    return Number(
      (this.db.prepare("SELECT COUNT(*) AS n FROM jobs").get() as Row).n,
    );
  }

  /** Remove jobs posted more than 45 days ago, unless a persona saved or applied to them (A-06). */
  prune(now = new Date()): number {
    const cutoff = new Date(now.getTime() - KEEP_DAYS * DAY).toISOString();
    return this.tx(() => {
      const keep =
        "SELECT job_id FROM job_state WHERE saved = 1 OR applied = 1";
      this.db
        .prepare(
          `DELETE FROM matches WHERE job_id IN (SELECT id FROM jobs WHERE posted_at < ? AND id NOT IN (${keep}))`,
        )
        .run(cutoff);
      this.db
        .prepare(
          `DELETE FROM job_state WHERE job_id IN (SELECT id FROM jobs WHERE posted_at < ? AND id NOT IN (${keep}))`,
        )
        .run(cutoff);
      return Number(
        this.db
          .prepare(
            `DELETE FROM jobs WHERE posted_at < ? AND id NOT IN (${keep})`,
          )
          .run(cutoff).changes,
      );
    });
  }

  /** Recompute matches for one persona, or all, over every stored job. */
  rematch(personaId?: number): void {
    const personas =
      personaId === undefined
        ? this.listPersonas()
        : [this.getPersona(personaId)].filter((p): p is Persona => p !== null);
    if (personas.length === 0) return;
    const compiled = personas.map(compilePersona);
    const rows = this.db.prepare("SELECT * FROM jobs").all() as Row[];
    this.tx(() => {
      const del = this.db.prepare("DELETE FROM matches WHERE persona_id = ?");
      const ins = this.db.prepare(
        "INSERT INTO matches (persona_id, job_id, keywords) VALUES (?, ?, ?)",
      );
      for (const cp of compiled) del.run(cp.id);
      for (const r of rows) {
        const job = rowToJob(r);
        for (const cp of compiled) {
          const hits = matchJob(job, cp);
          if (hits) ins.run(cp.id, job.id, JSON.stringify(hits));
        }
      }
    });
  }

  // ---- per-persona state ----

  setState(
    personaId: number,
    jobId: string,
    patch: Partial<JobState>,
    now = new Date(),
  ): JobState {
    const cur = this.getState(personaId, jobId);
    const next = { ...cur, ...patch };
    this.db
      .prepare(
        `INSERT INTO job_state (persona_id, job_id, saved, hidden, applied, updated_at) VALUES (?, ?, ?, ?, ?, ?)
         ON CONFLICT (persona_id, job_id) DO UPDATE SET saved = excluded.saved, hidden = excluded.hidden,
         applied = excluded.applied, updated_at = excluded.updated_at`,
      )
      .run(
        personaId,
        jobId,
        next.saved ? 1 : 0,
        next.hidden ? 1 : 0,
        next.applied ? 1 : 0,
        now.toISOString(),
      );
    return next;
  }

  getState(personaId: number, jobId: string): JobState {
    const r = this.db
      .prepare(
        "SELECT saved, hidden, applied FROM job_state WHERE persona_id = ? AND job_id = ?",
      )
      .get(personaId, jobId) as Row | undefined;
    return {
      saved: Number(r?.saved) === 1,
      hidden: Number(r?.hidden) === 1,
      applied: Number(r?.applied) === 1,
    };
  }

  // ---- listing ----

  listJobs(query: JobQuery): { total: number; jobs: ListedJob[] } {
    const view = query.view ?? "all";
    // Saved / Applied / Hidden start from the persona's marks, so a job stays reachable
    // after a persona edit stops matching it. "All" starts from current matches.
    const byState = view !== "all";
    const where = [byState ? "s.persona_id = ?" : "m.persona_id = ?"];
    const args: (string | number)[] = [query.personaId];
    if (view === "all") where.push("COALESCE(s.hidden, 0) = 0");
    if (view === "saved") where.push("s.saved = 1");
    if (view === "applied") where.push("s.applied = 1");
    if (view === "hidden") where.push("s.hidden = 1");
    if (query.q) {
      where.push(
        "(j.title LIKE ? OR j.company LIKE ? OR j.description LIKE ? OR j.location LIKE ?)",
      );
      const like = `%${query.q}%`;
      args.push(like, like, like, like);
    }
    if (query.keyword) {
      where.push("m.keywords LIKE ?");
      args.push(`%${JSON.stringify(query.keyword).slice(1, -1)}%`);
    }
    if (query.place) {
      where.push("(j.location LIKE ? OR j.country_hint LIKE ?)");
      args.push(`%${query.place}%`, `%${query.place}%`);
    }
    if (query.source) {
      where.push("j.source = ?");
      args.push(query.source);
    }
    if (query.days) {
      const now = query.now ?? new Date();
      where.push("j.posted_at >= ?");
      args.push(new Date(now.getTime() - query.days * DAY).toISOString());
    }
    if (query.since) {
      where.push("j.first_seen_at > ?");
      args.push(query.since);
    }
    const from = byState
      ? `FROM job_state s JOIN jobs j ON j.id = s.job_id
      LEFT JOIN matches m ON m.persona_id = s.persona_id AND m.job_id = s.job_id WHERE ${where.join(" AND ")}`
      : `FROM matches m JOIN jobs j ON j.id = m.job_id
      LEFT JOIN job_state s ON s.persona_id = m.persona_id AND s.job_id = m.job_id WHERE ${where.join(" AND ")}`;
    const total = Number(
      (this.db.prepare(`SELECT COUNT(*) AS n ${from}`).get(...args) as Row).n,
    );
    const limit = Math.min(Math.max(query.limit ?? 50, 1), 200);
    const offset = Math.max(query.offset ?? 0, 0);
    const rows = this.db
      .prepare(
        `SELECT j.*, m.keywords AS matched, s.saved, s.hidden, s.applied ${from} ORDER BY j.posted_at DESC, j.id LIMIT ? OFFSET ?`,
      )
      .all(...args, limit, offset) as Row[];
    return {
      total,
      jobs: rows.map((r) => ({
        ...rowToJob(r),
        matched: r.matched ? JSON.parse(String(r.matched)) : [],
        saved: Number(r.saved) === 1,
        hidden: Number(r.hidden) === 1,
        applied: Number(r.applied) === 1,
      })),
    };
  }

  /** Sources and keyword counts for the filter menus. */
  facets(personaId: number): {
    sources: string[];
    keywords: Record<string, number>;
  } {
    const sources = (
      this.db
        .prepare(
          "SELECT DISTINCT j.source FROM matches m JOIN jobs j ON j.id = m.job_id WHERE m.persona_id = ? ORDER BY 1",
        )
        .all(personaId) as Row[]
    ).map((r) => String(r.source));
    const keywords: Record<string, number> = {};
    for (const r of this.db
      .prepare("SELECT keywords FROM matches WHERE persona_id = ?")
      .all(personaId) as Row[]) {
      for (const k of JSON.parse(String(r.keywords)) as string[])
        keywords[k] = (keywords[k] ?? 0) + 1;
    }
    return { sources, keywords };
  }

  // ---- settings ----

  getSettings(): Settings {
    const out: Settings = { ...DEFAULT_SETTINGS };
    for (const r of this.db
      .prepare("SELECT key, value FROM settings")
      .all() as Row[]) {
      const key = String(r.key) as keyof Settings;
      if (key in out)
        (out as unknown as Record<string, unknown>)[key] = JSON.parse(
          String(r.value),
        );
    }
    return out;
  }

  saveSettings(patch: Partial<Settings>): Settings {
    const stmt = this.db.prepare(
      "INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT (key) DO UPDATE SET value = excluded.value",
    );
    for (const [k, v] of Object.entries(patch)) {
      if (k in DEFAULT_SETTINGS && v !== undefined)
        stmt.run(k, JSON.stringify(v));
    }
    return this.getSettings();
  }

  // ---- runs ----

  startRun(source: string, now = new Date()): number {
    return Number(
      this.db
        .prepare("INSERT INTO runs (started_at, source) VALUES (?, ?)")
        .run(now.toISOString(), source).lastInsertRowid,
    );
  }

  finishRun(
    id: number,
    fetched: number,
    added: number,
    error: string | null,
    now = new Date(),
  ): void {
    this.db
      .prepare(
        "UPDATE runs SET finished_at = ?, fetched = ?, added = ?, error = ? WHERE id = ?",
      )
      .run(now.toISOString(), fetched, added, error, id);
    this.db
      .prepare(
        "DELETE FROM runs WHERE id NOT IN (SELECT id FROM runs ORDER BY id DESC LIMIT 500)",
      )
      .run();
  }

  /** The latest run of each source. */
  lastRuns(): RunRecord[] {
    const rows = this.db
      .prepare(
        "SELECT * FROM runs WHERE id IN (SELECT MAX(id) FROM runs GROUP BY source) ORDER BY source",
      )
      .all() as Row[];
    return rows.map((r) => ({
      id: Number(r.id),
      startedAt: String(r.started_at),
      finishedAt: r.finished_at ? String(r.finished_at) : null,
      source: String(r.source),
      fetched: Number(r.fetched),
      added: Number(r.added),
      error: r.error ? String(r.error) : null,
    }));
  }
}
