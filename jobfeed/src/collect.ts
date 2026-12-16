import {
  makeFetchText,
  type Source,
  type SourceContext,
} from "./sources/common.ts";
import { SOURCES } from "./sources/index.ts";
import type { Store } from "./store.ts";

const HOUR = 3_600_000;
export const FRESH_DAYS = 14;

export interface CollectOptions {
  sources?: Source[];
  fetchText?: SourceContext["fetchText"];
  now?: Date;
  /** Ignore each source's minimum interval ("Run now"). */
  force?: boolean;
  log?: (msg: string) => void;
}

export interface SourceSummary {
  source: string;
  fetched: number;
  added: number;
  skipped?: string;
  error?: string;
}

let running: Promise<SourceSummary[]> | null = null;

export function isCollecting(): boolean {
  return running !== null;
}

/** One collect run. A second call while one is running waits for that run instead of starting another. */
export function runCollect(
  store: Store,
  opts: CollectOptions = {},
): Promise<SourceSummary[]> {
  if (!running) {
    running = collectOnce(store, opts).finally(() => {
      running = null;
    });
  }
  return running;
}

async function collectOnce(
  store: Store,
  opts: CollectOptions,
): Promise<SourceSummary[]> {
  const now = opts.now ?? new Date();
  const log = opts.log ?? (() => {});
  const keywords = [
    ...new Set(
      store
        .listPersonas()
        .flatMap((p) => p.keywords.map((k) => k.trim()).filter(Boolean)),
    ),
  ];
  const ctx: SourceContext = {
    keywords,
    settings: store.getSettings(),
    now,
    fetchText: opts.fetchText ?? makeFetchText(),
  };
  const freshFrom = now.getTime() - FRESH_DAYS * 24 * HOUR;
  const out: SourceSummary[] = [];

  for (const source of opts.sources ?? SOURCES) {
    if (!source.enabled(ctx)) {
      out.push({ source: source.name, fetched: 0, added: 0, skipped: "off" });
      continue;
    }
    const last = store.lastRunStart(source.name);
    if (
      !opts.force &&
      last &&
      now.getTime() - Date.parse(last) <
        source.minIntervalHours * HOUR - 5 * 60_000
    ) {
      out.push({
        source: source.name,
        fetched: 0,
        added: 0,
        skipped: "ran recently",
      });
      continue;
    }
    const runId = store.startRun(source.name, now);
    let fetched = 0;
    let added = 0;
    let error: string | null = null;
    try {
      const jobs = await source.fetch(ctx);
      const warnings = (jobs as { warnings?: string[] }).warnings;
      if (warnings?.length) error = `partly failed: ${warnings.join("; ")}`;
      fetched = jobs.length;
      for (const job of jobs) {
        const posted = Date.parse(job.postedAt);
        if (Number.isNaN(posted) || posted < freshFrom) continue;
        if (posted > now.getTime() + 24 * HOUR)
          job.postedAt = now.toISOString();
        if (store.knows(job)) {
          store.upsertJob(job, now);
          continue;
        }
        if (source.enrich && !job.description) await source.enrich(job, ctx);
        if (store.upsertJob(job, now) === "added") added++;
      }
    } catch (err) {
      error = (err as Error).message;
    }
    store.finishRun(runId, fetched, added, error, new Date());
    log(
      `${source.name}: fetched ${fetched}, new ${added}${error ? `, problem: ${error}` : ""}`,
    );
    out.push({
      source: source.name,
      fetched,
      added,
      ...(error ? { error } : {}),
    });
  }

  const pruned = store.prune(now);
  store.rematch();
  log(`run done: ${store.countJobs()} jobs stored, ${pruned} old removed`);
  return out;
}
