import { createHash } from "node:crypto";
import { toIso } from "../text.ts";
import type { JobInput } from "../types.ts";
import {
  asArray,
  asRecord,
  asString,
  fetchJson,
  type Source,
} from "./common.ts";

// Google Jobs through SerpApi (engine=google_jobs). Google Jobs lists postings from
// LinkedIn, Indeed, Glassdoor and company sites, so this is how the feed sees those
// boards without scraping them. Free plan: 250 searches a month, so run once a day.

export const MAX_GOOGLE_SEARCHES = 8;

/** "AI OR logistics @ Romania" -> { what: "AI OR logistics", where: "Romania" } */
export function parseSearchLine(line: string): { what: string; where: string } {
  const at = line.lastIndexOf("@");
  if (at < 0) return { what: line.trim(), where: "" };
  return { what: line.slice(0, at).trim(), where: line.slice(at + 1).trim() };
}

/** "3 days ago", "12 hours ago", "1 month ago" -> ISO date; unknown -> now. */
export function postedAgo(text: string, now: Date): string {
  const m = text.toLowerCase().match(/(\d+)\+?\s*(minute|hour|day|week|month)/);
  if (!m) return now.toISOString();
  const n = Number(m[1]);
  const unit = {
    minute: 60_000,
    hour: 3_600_000,
    day: 86_400_000,
    week: 7 * 86_400_000,
    month: 30 * 86_400_000,
  }[m[2] as "day"];
  return new Date(now.getTime() - n * unit).toISOString();
}

export function parseGoogleJobs(
  json: unknown,
  where: string,
  now: Date,
): JobInput[] {
  return asArray(asRecord(json)?.jobs_results).flatMap((raw) => {
    const r = asRecord(raw);
    if (!r) return [];
    const title = asString(r.title);
    const options = asArray(r.apply_options)
      .map((o) => ({
        site: asString(asRecord(o)?.title),
        link: asString(asRecord(o)?.link),
      }))
      .filter((o) => /^https?:\/\//.test(o.link));
    const url = options[0]?.link || asString(r.share_link);
    const ext = asRecord(r.detected_extensions);
    const highlights = asArray(r.job_highlights)
      .map((h) => {
        const rec = asRecord(h);
        const items = asArray(rec?.items).map(asString).filter(Boolean);
        return items.length
          ? `${asString(rec?.title)}\n${items.map((i) => `• ${i}`).join("\n")}`
          : "";
      })
      .filter(Boolean);
    const via = asString(r.via).replace(/^via\s+/i, "");
    const description = [
      asString(r.description),
      ...highlights,
      options.length
        ? `Apply on: ${options
            .map((o) => o.site)
            .filter(Boolean)
            .join(", ")}`
        : "",
    ]
      .filter(Boolean)
      .join("\n\n");
    const location = asString(r.location);
    if (!title || !url) return [];
    return [
      {
        source: "googlejobs",
        // Google's job_id is long base64 JSON; hash all of it so distinct jobs never collide.
        sourceId: createHash("sha256")
          .update(asString(r.job_id) || url)
          .digest("hex")
          .slice(0, 32),
        title,
        company: asString(r.company_name),
        location,
        remote:
          ext?.work_from_home === true || /remote|anywhere/i.test(location),
        url,
        description: via ? `${description}\n\nListed via ${via}` : description,
        postedAt:
          toIso(ext?.posted_at) ?? postedAgo(asString(ext?.posted_at), now),
        // The search's "where" is only where the search starts; Google can return jobs
        // elsewhere, so it only stands in when the listing has no location at all.
        countryHint: location ? undefined : where || undefined,
      },
    ];
  });
}

export const googleJobs: Source = {
  name: "googlejobs",
  minIntervalHours: 24,
  budgeted: true,
  enabled: (ctx) =>
    Boolean(ctx.settings.serpapiKey) &&
    ctx.settings.googleJobsSearches.length > 0,
  async fetch(ctx) {
    const out: JobInput[] = [];
    const errors: string[] = [];
    // One page (10 jobs) per search keeps the run at one paid call per line.
    for (const line of ctx.settings.googleJobsSearches.slice(
      0,
      MAX_GOOGLE_SEARCHES,
    )) {
      const { what, where } = parseSearchLine(line);
      if (!what) continue;
      const u = new URL("https://serpapi.com/search.json");
      u.searchParams.set("engine", "google_jobs");
      u.searchParams.set("q", what);
      if (where) u.searchParams.set("location", where);
      u.searchParams.set("hl", "en");
      u.searchParams.set("api_key", ctx.settings.serpapiKey);
      try {
        const json = asRecord(await fetchJson(ctx, u.toString()));
        // SerpApi answers 200 with { error } for "no results" and quota problems.
        const err = asString(json?.error);
        if (err && !/hasn't returned any results/i.test(err))
          throw new Error(err);
        out.push(...parseGoogleJobs(json, where, ctx.now));
      } catch (e) {
        errors.push(
          `${line}: ${e instanceof SyntaxError ? "not valid JSON" : (e as Error).message}`,
        );
      }
    }
    if (errors.length && out.length === 0) throw new Error(errors.join("; "));
    if (errors.length)
      (out as JobInput[] & { warnings?: string[] }).warnings = errors;
    return out;
  },
};
