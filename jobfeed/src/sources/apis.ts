import { htmlToText, toIso } from "../text.ts";
import type { JobInput } from "../types.ts";
import {
  asArray,
  asRecord,
  asString,
  fetchJson,
  type Source,
  type SourceContext,
} from "./common.ts";

function post(
  p: Omit<JobInput, "postedAt"> & { postedAt: string | null },
  now: Date,
): JobInput | null {
  if (!p.sourceId || !p.title || !p.url) return null;
  return { ...p, postedAt: p.postedAt ?? now.toISOString() };
}

// ---- Arbeitnow (EU, mostly Germany) ----
export function parseArbeitnow(json: unknown, now: Date): JobInput[] {
  return asArray(asRecord(json)?.data).flatMap((raw) => {
    const r = asRecord(raw);
    if (!r) return [];
    const job = post(
      {
        source: "arbeitnow",
        sourceId: asString(r.slug),
        title: asString(r.title),
        company: asString(r.company_name),
        location: asString(r.location),
        remote: r.remote === true,
        url: asString(r.url),
        description: htmlToText(asString(r.description)),
        postedAt: toIso(r.created_at),
        // Arbeitnow lists jobs in Germany (location is usually just the city).
        countryHint: "Germany",
      },
      now,
    );
    return job ? [job] : [];
  });
}

export const arbeitnow: Source = {
  name: "arbeitnow",
  minIntervalHours: 2,
  enabled: () => true,
  async fetch(ctx) {
    const out: JobInput[] = [];
    for (let page = 1; page <= 5; page++) {
      const json = await fetchJson(
        ctx,
        `https://www.arbeitnow.com/api/job-board-api?page=${page}`,
      );
      const jobs = parseArbeitnow(json, ctx.now);
      out.push(...jobs);
      if (jobs.length === 0 || !asRecord(asRecord(json)?.links)?.next) break;
    }
    return out;
  },
};

// ---- Remotive (remote jobs; asks for few calls a day) ----
export function parseRemotive(json: unknown, now: Date): JobInput[] {
  return asArray(asRecord(json)?.jobs).flatMap((raw) => {
    const r = asRecord(raw);
    if (!r) return [];
    const job = post(
      {
        source: "remotive",
        sourceId: asString(r.id),
        title: asString(r.title),
        company: asString(r.company_name),
        location: `Remote${asString(r.candidate_required_location) ? ` - ${asString(r.candidate_required_location)}` : ""}`,
        remote: true,
        url: asString(r.url),
        description: htmlToText(asString(r.description)),
        postedAt: toIso(r.publication_date),
      },
      now,
    );
    return job ? [job] : [];
  });
}

export const remotive: Source = {
  name: "remotive",
  minIntervalHours: 6,
  enabled: () => true,
  async fetch(ctx) {
    return parseRemotive(
      await fetchJson(ctx, "https://remotive.com/api/remote-jobs"),
      ctx.now,
    );
  },
};

// ---- Working Nomads (remote) ----
export function parseWorkingNomads(json: unknown, now: Date): JobInput[] {
  return asArray(json).flatMap((raw) => {
    const r = asRecord(raw);
    if (!r) return [];
    const url = asString(r.url);
    const job = post(
      {
        source: "workingnomads",
        sourceId: url.replace(/\/+$/, "").split("/").pop() ?? url,
        title: asString(r.title),
        company: asString(r.company_name),
        location: `Remote${asString(r.location) ? ` - ${asString(r.location)}` : ""}`,
        remote: true,
        url,
        description: htmlToText(asString(r.description)),
        postedAt: toIso(r.pub_date),
      },
      now,
    );
    return job ? [job] : [];
  });
}

export const workingNomads: Source = {
  name: "workingnomads",
  minIntervalHours: 2,
  enabled: () => true,
  async fetch(ctx) {
    return parseWorkingNomads(
      await fetchJson(ctx, "https://www.workingnomads.com/api/exposed_jobs/"),
      ctx.now,
    );
  },
};

// ---- Greenhouse company boards ----
export function parseGreenhouse(
  json: unknown,
  board: string,
  now: Date,
): JobInput[] {
  return asArray(asRecord(json)?.jobs).flatMap((raw) => {
    const r = asRecord(raw);
    if (!r) return [];
    const job = post(
      {
        source: "greenhouse",
        sourceId: `${board}-${asString(r.id)}`,
        title: asString(r.title),
        company: asString(r.company_name) || board,
        location: asString(asRecord(r.location)?.name),
        remote: /remote/i.test(asString(asRecord(r.location)?.name)),
        url: asString(r.absolute_url),
        description: htmlToText(asString(r.content)),
        postedAt: toIso(r.first_published) ?? toIso(r.updated_at),
      },
      now,
    );
    return job ? [job] : [];
  });
}

// ---- Lever company boards ----
export function parseLever(
  json: unknown,
  company: string,
  now: Date,
): JobInput[] {
  return asArray(json).flatMap((raw) => {
    const r = asRecord(raw);
    if (!r) return [];
    const cat = asRecord(r.categories);
    const locs = [
      asString(cat?.location),
      ...asArray(cat?.allLocations).map(asString),
    ].filter(Boolean);
    const country = asString(r.country);
    const job = post(
      {
        source: "lever",
        sourceId: `${company}-${asString(r.id)}`,
        title: asString(r.text),
        company,
        location: [...new Set(locs)].join(" | "),
        remote: asString(r.workplaceType) === "remote",
        url: asString(r.hostedUrl),
        description: [
          asString(r.openingPlain),
          asString(r.descriptionBodyPlain) || asString(r.descriptionPlain),
          asString(r.additionalPlain),
        ]
          .filter(Boolean)
          .join("\n\n"),
        postedAt: toIso(r.createdAt),
        countryHint: country || undefined,
      },
      now,
    );
    return job ? [job] : [];
  });
}

// ---- Ashby company boards ----
export function parseAshby(
  json: unknown,
  board: string,
  now: Date,
): JobInput[] {
  return asArray(asRecord(json)?.jobs).flatMap((raw) => {
    const r = asRecord(raw);
    if (!r || r.isListed === false) return [];
    const addr = asRecord(asRecord(r.address)?.postalAddress);
    const secondary = asArray(r.secondaryLocations).map((l) =>
      asString(asRecord(l)?.location),
    );
    const job = post(
      {
        source: "ashby",
        sourceId: `${board}-${asString(r.id)}`,
        title: asString(r.title),
        company: board,
        location: [asString(r.location), ...secondary]
          .filter(Boolean)
          .join(" | "),
        remote:
          r.isRemote === true ||
          asString(r.workplaceType).toLowerCase() === "remote",
        url: asString(r.jobUrl),
        description:
          asString(r.descriptionPlain) ||
          htmlToText(asString(r.descriptionHtml)),
        postedAt: toIso(r.publishedAt),
        countryHint: asString(addr?.addressCountry) || undefined,
      },
      now,
    );
    return job ? [job] : [];
  });
}

async function eachBoard(
  _ctx: SourceContext,
  boards: string[],
  one: (b: string) => Promise<JobInput[]>,
): Promise<JobInput[]> {
  const out: JobInput[] = [];
  const errors: string[] = [];
  for (const b of boards) {
    try {
      out.push(...(await one(b)));
    } catch (err) {
      errors.push(
        `${b}: ${err instanceof SyntaxError ? "not valid JSON" : (err as Error).message}`,
      );
    }
  }
  if (errors.length && out.length === 0 && boards.length > 0)
    throw new Error(errors.join("; "));
  if (errors.length)
    (out as JobInput[] & { warnings?: string[] }).warnings = errors;
  return out;
}

export const greenhouse: Source = {
  name: "greenhouse",
  minIntervalHours: 2,
  enabled: (ctx) => ctx.settings.greenhouseBoards.length > 0,
  fetch: (ctx) =>
    eachBoard(ctx, ctx.settings.greenhouseBoards, async (b) =>
      parseGreenhouse(
        await fetchJson(
          ctx,
          `https://boards-api.greenhouse.io/v1/boards/${encodeURIComponent(b)}/jobs?content=true`,
        ),
        b,
        ctx.now,
      ),
    ),
};

export const lever: Source = {
  name: "lever",
  minIntervalHours: 2,
  enabled: (ctx) => ctx.settings.leverCompanies.length > 0,
  fetch: (ctx) =>
    eachBoard(ctx, ctx.settings.leverCompanies, async (c) =>
      parseLever(
        await fetchJson(
          ctx,
          `https://api.lever.co/v0/postings/${encodeURIComponent(c)}?mode=json`,
        ),
        c,
        ctx.now,
      ),
    ),
};

export const ashby: Source = {
  name: "ashby",
  minIntervalHours: 2,
  enabled: (ctx) => ctx.settings.ashbyBoards.length > 0,
  fetch: (ctx) =>
    eachBoard(ctx, ctx.settings.ashbyBoards, async (b) =>
      parseAshby(
        await fetchJson(
          ctx,
          `https://api.ashbyhq.com/posting-api/job-board/${encodeURIComponent(b)}`,
        ),
        b,
        ctx.now,
      ),
    ),
};

// ---- Adzuna (EU + US; free key, ~250 calls a day) ----
export const ADZUNA_COUNTRIES: Record<string, string> = {
  gb: "United Kingdom",
  us: "United States",
  de: "Germany",
  fr: "France",
  nl: "Netherlands",
  es: "Spain",
  it: "Italy",
  pl: "Poland",
  at: "Austria",
  be: "Belgium",
  ch: "Switzerland",
};

export function parseAdzuna(
  json: unknown,
  country: string,
  now: Date,
): JobInput[] {
  return asArray(asRecord(json)?.results).flatMap((raw) => {
    const r = asRecord(raw);
    if (!r) return [];
    const job = post(
      {
        source: "adzuna",
        sourceId: asString(r.id),
        title: htmlToText(asString(r.title)),
        company: asString(asRecord(r.company)?.display_name),
        location: asString(asRecord(r.location)?.display_name),
        remote: /remote/i.test(
          `${asString(r.title)} ${asString(asRecord(r.location)?.display_name)}`,
        ),
        url: asString(r.redirect_url),
        description: htmlToText(asString(r.description)),
        postedAt: toIso(r.created),
        countryHint: ADZUNA_COUNTRIES[country],
      },
      now,
    );
    return job ? [job] : [];
  });
}

/** Single search words for Adzuna's `what_or` (any word matches; the persona rule filters later). */
export function adzunaWords(keywords: string[]): string {
  const words = new Set<string>();
  for (const k of keywords) {
    for (const w of k.trim().toLowerCase().split(/\s+/)) if (w) words.add(w);
  }
  return [...words].join(" ");
}

export const adzuna: Source = {
  name: "adzuna",
  minIntervalHours: 6,
  enabled: (ctx) =>
    Boolean(ctx.settings.adzunaAppId && ctx.settings.adzunaAppKey) &&
    ctx.keywords.length > 0,
  fetch: (ctx) =>
    eachBoard(ctx, Object.keys(ADZUNA_COUNTRIES), async (country) => {
      const out: JobInput[] = [];
      for (let page = 1; page <= 2; page++) {
        const u = new URL(
          `https://api.adzuna.com/v1/api/jobs/${country}/search/${page}`,
        );
        u.searchParams.set("app_id", ctx.settings.adzunaAppId);
        u.searchParams.set("app_key", ctx.settings.adzunaAppKey);
        u.searchParams.set("results_per_page", "50");
        u.searchParams.set("max_days_old", "14");
        u.searchParams.set("sort_by", "date");
        u.searchParams.set("what_or", adzunaWords(ctx.keywords));
        u.searchParams.set("content-type", "application/json");
        const jobs = parseAdzuna(
          await fetchJson(ctx, u.toString()),
          country,
          ctx.now,
        );
        out.push(...jobs);
        if (jobs.length < 50) break;
      }
      return out;
    }),
};
