import type { JobInput, Settings } from "../types.ts";

export type UnknownRecord = Record<string, unknown>;

export const FEED_UA =
  "JobFeed/1.0 (personal job search; +https://github.com/rzvsd/jobops)";

export interface SourceContext {
  /** Every keyword of every persona, for sources that search by keyword. */
  keywords: string[];
  settings: Settings;
  now: Date;
  fetchText(
    url: string,
    opts?: { accept?: string; userAgent?: string },
  ): Promise<{ status: number; text: string }>;
}

export interface Source {
  name: string;
  /** Minimum hours between two runs of this source (some APIs ask for few calls a day). */
  minIntervalHours: number;
  /** Paid per call (free monthly quota): "Run now" does not bypass the interval. */
  budgeted?: boolean;
  enabled(ctx: SourceContext): boolean;
  fetch(ctx: SourceContext): Promise<JobInput[]>;
  /** Fill in a description for a job seen for the first time (list pages without text). */
  enrich?(job: JobInput, ctx: SourceContext): Promise<void>;
}

export function asRecord(v: unknown): UnknownRecord | null {
  return v && typeof v === "object" && !Array.isArray(v)
    ? (v as UnknownRecord)
    : null;
}

export function asString(v: unknown): string {
  return typeof v === "string"
    ? v.trim()
    : typeof v === "number"
      ? String(v)
      : "";
}

export function asArray(v: unknown): unknown[] {
  return Array.isArray(v) ? v : [];
}

export async function fetchJson(
  ctx: SourceContext,
  url: string,
): Promise<unknown> {
  const res = await ctx.fetchText(url, { accept: "application/json" });
  if (res.status === 404)
    throw new Error(
      `not found (404): ${url.replace(/(app_key|api_key)=[^&]+/g, "$1=***")}`,
    );
  if (res.status !== 200)
    throw new Error(`HTTP ${res.status} from ${new URL(url).host}`);
  return JSON.parse(res.text);
}

export function sleep(ms: number): Promise<void> {
  return new Promise((r) => setTimeout(r, ms));
}

/** Real fetch with a timeout; tests pass their own fetchText instead. */
export function makeFetchText(delayMs = 400): SourceContext["fetchText"] {
  return async (url, opts = {}) => {
    await sleep(delayMs);
    const res = await fetch(url, {
      headers: {
        Accept: opts.accept ?? "*/*",
        "User-Agent": opts.userAgent ?? FEED_UA,
        "Accept-Language": "en,ro;q=0.8",
      },
      redirect: "follow",
      signal: AbortSignal.timeout(25_000),
    });
    return { status: res.status, text: await res.text() };
  };
}
