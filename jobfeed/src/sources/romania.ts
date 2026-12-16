import { htmlToText, normalize, toIso } from "../text.ts";
import type { JobInput } from "../types.ts";
import {
  asArray,
  asRecord,
  asString,
  type Source,
  type SourceContext,
  type UnknownRecord,
} from "./common.ts";

// Ported from extractors/romania (same public endpoints and page shapes, Dec 2026).

/** Romanian sites answer plain browsers; this matches what extractors/romania sends. */
const BROWSER_UA =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";
const MAX_ENRICH = 30;

export function toSlug(v: string): string {
  return normalize(v)
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

export function extractScriptJson(html: string, id: string): unknown {
  const m = html.match(
    new RegExp(`<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)</script>`, "i"),
  );
  if (!m) return undefined;
  try {
    return JSON.parse(m[1] as string);
  } catch {
    return undefined;
  }
}

const NUXT_WRAPPERS = new Set([
  "ShallowReactive",
  "Reactive",
  "Ref",
  "ShallowRef",
  "EmptyRef",
]);

/** Rebuilds a Nuxt 3 `__NUXT_DATA__` payload (devalue's flat array format). */
export function unflattenNuxtData(payload: unknown): unknown {
  if (!Array.isArray(payload)) return undefined;
  const memo = new Map<number, unknown>();
  const hydrate = (index: unknown): unknown => {
    if (typeof index !== "number") return index;
    if (index < 0) return undefined;
    if (memo.has(index)) return memo.get(index);
    const value = payload[index];
    if (Array.isArray(value)) {
      const tag = value[0];
      if (typeof tag === "string" && NUXT_WRAPPERS.has(tag)) {
        const inner = hydrate(value[1]);
        memo.set(index, inner);
        return inner;
      }
      if (tag === "Date") {
        memo.set(index, value[1]);
        return value[1];
      }
      if (
        tag === "Set" ||
        tag === "Map" ||
        tag === "null" ||
        tag === "BigInt"
      ) {
        memo.set(index, null);
        return null;
      }
      const out: unknown[] = [];
      memo.set(index, out);
      for (const item of value) out.push(hydrate(item));
      return out;
    }
    if (value && typeof value === "object") {
      const out: UnknownRecord = {};
      memo.set(index, out);
      for (const [k, child] of Object.entries(value)) out[k] = hydrate(child);
      return out;
    }
    memo.set(index, value);
    return value;
  };
  return hydrate(0);
}

function ejobsStore(html: string): UnknownRecord | null {
  const root = asRecord(
    unflattenNuxtData(extractScriptJson(html, "__NUXT_DATA__")),
  );
  return asRecord(asRecord(asRecord(root?.pinia)?.jobs));
}

export function parseEJobsCities(payload: unknown): Map<number, string> {
  const out = new Map<number, string>();
  for (const row of asArray(payload)) {
    if (!Array.isArray(row)) continue;
    const name =
      asString(row[3]) ||
      asString(asRecord(row[3])?.ro) ||
      asString(asRecord(row[3])?.en);
    if (typeof row[0] === "number" && name) out.set(row[0], name);
  }
  return out;
}

export function parseEJobsList(
  html: string,
  cities: Map<number, string>,
  now: Date,
): JobInput[] {
  const list = asArray(ejobsStore(html)?._listItems);
  return list.flatMap((raw) => {
    const r = asRecord(raw);
    const id = asString(r?.id);
    const title = asString(r?.title);
    const slug = asString(r?.slug);
    const company = asString(asRecord(r?.company)?.name);
    if (!r || !id || !title || !slug || !company) return [];
    const places = asArray(r.locations)
      .map((l) => cities.get(Number(asRecord(l)?.cityId)) ?? "")
      .filter(Boolean);
    return [
      {
        source: "ejobs",
        sourceId: id,
        title,
        company,
        location: places.join(", "),
        remote: false,
        url: `https://www.ejobs.ro/user/locuri-de-munca/${slug}/${id}`,
        description: "",
        postedAt: toIso(r.creationDate) ?? now.toISOString(),
        countryHint: "Romania",
      },
    ];
  });
}

export function parseEJobsDetail(html: string): {
  description: string;
  remote: boolean;
} {
  const cur = asRecord(ejobsStore(html)?._current);
  const desc = asString(asRecord(cur?.details)?.jobDescription);
  return {
    description: htmlToText(desc),
    remote: /remote/i.test(asString(cur?.workModel)),
  };
}

export function parseBestJobsList(
  json: unknown,
  now: Date,
): { jobs: JobInput[]; next: string } {
  const rec = asRecord(json);
  const jobs = asArray(rec?.items).flatMap((raw) => {
    const r = asRecord(raw);
    const id = asString(r?.id);
    const slug = asString(r?.slug);
    const title = asString(r?.title);
    const company = asString(r?.companyName);
    if (!r || !id || !slug || !title || !company || r.active === false)
      return [];
    return [
      {
        source: "bestjobs",
        sourceId: id,
        title,
        company,
        location: asArray(r.locations)
          .map((l) => asString(asRecord(l)?.name))
          .filter(Boolean)
          .join(", "),
        remote: asString(r.workMode).toLowerCase() === "remote",
        url: `https://www.bestjobs.eu/loc-de-munca/${slug}`,
        description: "",
        postedAt: toIso(r.createdAt ?? r.publishedAt) ?? now.toISOString(),
        countryHint: "Romania",
      },
    ];
  });
  return { jobs, next: asString(rec?.nextCursor) };
}

export function parseBestJobsDetail(html: string): string {
  const data = asRecord(extractScriptJson(html, "__NEXT_DATA__"));
  return htmlToText(
    asString(
      asRecord(asRecord(asRecord(data?.props)?.pageProps)?.job)?.description,
    ),
  );
}

function makeEnricher(
  parse: (html: string, job: JobInput) => void,
): Source["enrich"] {
  let count = 0;
  let runAt = 0;
  return async (job: JobInput, ctx: SourceContext) => {
    if (runAt !== ctx.now.getTime()) {
      runAt = ctx.now.getTime();
      count = 0;
    }
    if (count >= MAX_ENRICH) return;
    count++;
    try {
      const res = await ctx.fetchText(job.url, {
        userAgent: BROWSER_UA,
        accept: "text/html",
      });
      if (res.status === 200) parse(res.text, job);
    } catch {
      // keep the job without a description
    }
  };
}

export const ejobs: Source = {
  name: "ejobs",
  minIntervalHours: 2,
  enabled: (ctx) => ctx.keywords.length > 0,
  async fetch(ctx) {
    let cities = new Map<number, string>();
    try {
      const res = await ctx.fetchText("https://www.ejobs.ro/api/cities", {
        userAgent: BROWSER_UA,
        accept: "application/json",
      });
      if (res.status === 200) cities = parseEJobsCities(JSON.parse(res.text));
    } catch {
      // places stay empty; country hint still says Romania
    }
    const out: JobInput[] = [];
    let failures = 0;
    for (const kw of ctx.keywords) {
      const res = await ctx.fetchText(
        `https://www.ejobs.ro/locuri-de-munca/${toSlug(kw)}`,
        { userAgent: BROWSER_UA, accept: "text/html" },
      );
      if (res.status !== 200) {
        failures++;
        continue;
      }
      out.push(...parseEJobsList(res.text, cities, ctx.now));
    }
    if (failures === ctx.keywords.length)
      throw new Error("eJobs answered no search (blocked or changed)");
    return out;
  },
  enrich: makeEnricher((html, job) => {
    const d = parseEJobsDetail(html);
    if (d.description) job.description = d.description;
    if (d.remote) job.remote = true;
  }),
};

export const bestjobs: Source = {
  name: "bestjobs",
  minIntervalHours: 2,
  enabled: (ctx) => ctx.keywords.length > 0,
  async fetch(ctx) {
    const out: JobInput[] = [];
    let failures = 0;
    for (const kw of ctx.keywords) {
      const u = new URL("https://www.bestjobs.eu/api/proxy/v2/jobs");
      u.searchParams.set("limit", "24");
      u.searchParams.set("keyword", kw);
      try {
        const res = await ctx.fetchText(u.toString(), {
          userAgent: BROWSER_UA,
          accept: "application/json",
        });
        if (res.status !== 200) throw new Error(String(res.status));
        out.push(...parseBestJobsList(JSON.parse(res.text), ctx.now).jobs);
      } catch {
        failures++;
      }
    }
    if (failures === ctx.keywords.length)
      throw new Error("BestJobs answered no search (blocked or changed)");
    return out;
  },
  enrich: makeEnricher((html, job) => {
    const d = parseBestJobsDetail(html);
    if (d) job.description = d;
  }),
};
