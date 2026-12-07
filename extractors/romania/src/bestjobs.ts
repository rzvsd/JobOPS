import type { CreateJobInput } from "@shared/types/jobs";
import {
  asId,
  asRecord,
  asString,
  extractScriptJson,
  fetchText,
  htmlToText,
  toSlug,
  type UnknownRecord,
  type WorkplaceType,
} from "./common";

export const BESTJOBS_ORIGIN = "https://www.bestjobs.eu";
const BESTJOBS_PAGE_SIZE = 24;

export function buildBestJobsSearchUrl(args: {
  searchTerm: string;
  citySlug?: string;
  cursor?: string;
}): string {
  const url = new URL(`${BESTJOBS_ORIGIN}/api/proxy/v2/jobs`);
  url.searchParams.set("limit", String(BESTJOBS_PAGE_SIZE));
  url.searchParams.set("keyword", args.searchTerm);
  if (args.citySlug) url.searchParams.append("location[]", args.citySlug);
  if (args.cursor) url.searchParams.set("cursor", args.cursor);
  return url.toString();
}

function toWorkplaceType(value: unknown): WorkplaceType | undefined {
  const raw = asString(value)?.toLowerCase();
  if (raw === "remote") return "remote";
  if (raw === "hybrid") return "hybrid";
  if (raw === "onsite" || raw === "on-site" || raw === "office")
    return "onsite";
  return undefined;
}

function asHttpUrl(value: unknown): string | undefined {
  const raw = asString(value);
  if (!raw) return undefined;
  try {
    const url = new URL(raw);
    return url.protocol === "https:" || url.protocol === "http:"
      ? url.toString()
      : undefined;
  } catch {
    return undefined;
  }
}

export function mapBestJobsJob(item: UnknownRecord): CreateJobInput | null {
  const id = asId(item.id);
  const title = asString(item.title);
  const slug = asString(item.slug);
  const employer = asString(item.companyName);
  if (!id || !title || !slug || !employer) return null;
  if (item.active === false) return null;

  const jobUrl = `${BESTJOBS_ORIGIN}/loc-de-munca/${slug}`;
  const locations = Array.isArray(item.locations)
    ? item.locations
        .map((loc) => asString(asRecord(loc)?.name))
        .filter((name): name is string => Boolean(name))
    : [];
  const location = locations.length ? locations.join(", ") : undefined;
  const workplaceType = toWorkplaceType(item.workMode);
  const ownApplyUrl =
    item.hasOwnApplyUrl === true ? asHttpUrl(item.ownApplyUrl) : undefined;
  const salary = asString(item.salary);
  const estimated = asString(item.estimatedSalary);

  return {
    source: "bestjobs",
    sourceJobId: id,
    title,
    employer,
    jobUrl,
    applicationLink: ownApplyUrl ?? jobUrl,
    jobUrlDirect: ownApplyUrl,
    location,
    locationEvidence: {
      location,
      city: locations[0],
      country: "Romania",
      workplaceType,
      isRemote: workplaceType === "remote",
      isHybrid: workplaceType === "hybrid",
      source: "bestjobs",
    },
    salary: salary ?? (estimated ? `${estimated} (estimated)` : undefined),
    isRemote: workplaceType === "remote",
    workFromHomeType: workplaceType,
  };
}

export function parseBestJobsListResponse(payload: unknown): {
  items: UnknownRecord[];
  nextCursor?: string;
} {
  const record = asRecord(payload);
  if (!record || !Array.isArray(record.items)) {
    throw new Error("BestJobs returned an invalid jobs response");
  }
  return {
    items: record.items
      .map(asRecord)
      .filter((item): item is UnknownRecord => Boolean(item)),
    nextCursor: asString(record.nextCursor),
  };
}

/** Reads the full description from a job page's `__NEXT_DATA__`. */
export function parseBestJobsDetailPage(html: string): {
  description?: string;
} {
  const data = asRecord(extractScriptJson(html, "__NEXT_DATA__"));
  const job = asRecord(asRecord(asRecord(data?.props)?.pageProps)?.job);
  const description = asString(job?.description);
  return { description: description ? htmlToText(description) : undefined };
}

export async function enrichBestJobsJob(
  job: CreateJobInput,
  fetchImpl?: typeof fetch,
): Promise<void> {
  try {
    const page = await fetchText(job.jobUrl, { fetchImpl });
    if (page.status !== 200) return;
    const detail = parseBestJobsDetailPage(page.text);
    if (detail.description) job.jobDescription = detail.description;
  } catch {
    // Keep the listing without a description.
  }
}

export async function searchBestJobs(args: {
  searchTerm: string;
  city?: string;
  maxJobs: number;
  maxPages?: number;
  fetchImpl?: typeof fetch;
  shouldCancel?: () => boolean;
  delay?: () => Promise<void>;
}): Promise<CreateJobInput[]> {
  const citySlug = args.city ? toSlug(args.city) || undefined : undefined;
  const jobs: CreateJobInput[] = [];
  const seen = new Set<string>();
  let cursor: string | undefined;

  for (let page = 1; page <= (args.maxPages ?? 5); page += 1) {
    if (args.shouldCancel?.()) break;
    if (page > 1) await args.delay?.();
    const response = await fetchText(
      buildBestJobsSearchUrl({ searchTerm: args.searchTerm, citySlug, cursor }),
      { fetchImpl: args.fetchImpl, accept: "application/json" },
    );
    if (response.status !== 200) {
      // Keep what earlier pages found; only a failed first page is an error.
      if (page > 1) break;
      throw new Error(`BestJobs search failed with status ${response.status}`);
    }
    const parsed = parseBestJobsListResponse(JSON.parse(response.text));
    let added = 0;
    for (const item of parsed.items) {
      const job = mapBestJobsJob(item);
      if (!job || seen.has(job.jobUrl)) continue;
      seen.add(job.jobUrl);
      jobs.push(job);
      added += 1;
      if (jobs.length >= args.maxJobs) return jobs;
    }
    // Open jobs come first; once a page holds only closed ("passive") ones, stop.
    if (!added || !parsed.nextCursor) break;
    cursor = parsed.nextCursor;
  }
  return jobs;
}
