import type { CreateJobInput } from "@shared/types/jobs";
import {
  asId,
  asNumber,
  asRecord,
  asString,
  extractScriptJson,
  fetchText,
  htmlToText,
  toSlug,
  type UnknownRecord,
  unflattenNuxtData,
  type WorkplaceType,
} from "./common";

export const EJOBS_ORIGIN = "https://www.ejobs.ro";

export interface EJobsCity {
  id: number;
  slug: string;
  name: string;
}

/** `/api/cities` rows look like `[id, slug, countyId, name | { ro, en }]`. */
export function parseEJobsCities(payload: unknown): EJobsCity[] {
  if (!Array.isArray(payload)) return [];
  const cities: EJobsCity[] = [];
  for (const row of payload) {
    if (!Array.isArray(row)) continue;
    const id = asNumber(row[0]);
    const slug = asString(row[1]);
    const rawName = row[3];
    const name =
      asString(rawName) ??
      asString(asRecord(rawName)?.ro) ??
      asString(asRecord(rawName)?.en);
    if (id !== undefined && slug && name) cities.push({ id, slug, name });
  }
  return cities;
}

export async function loadEJobsCities(
  fetchImpl?: typeof fetch,
): Promise<EJobsCity[]> {
  try {
    const response = await fetchText(`${EJOBS_ORIGIN}/api/cities`, {
      fetchImpl,
      accept: "application/json",
    });
    if (response.status !== 200) return [];
    return parseEJobsCities(JSON.parse(response.text));
  } catch {
    return [];
  }
}

export function buildEJobsSearchUrl(args: {
  searchTerm: string;
  citySlug?: string;
  page?: number;
}): string {
  const parts = [`${EJOBS_ORIGIN}/locuri-de-munca`];
  if (args.citySlug) parts.push(args.citySlug);
  parts.push(toSlug(args.searchTerm));
  const page = Math.max(1, Math.floor(args.page ?? 1));
  if (page > 1) parts.push(`pagina${page}`);
  return parts.join("/");
}

function readJobsStore(html: string): UnknownRecord | null {
  const root = asRecord(
    unflattenNuxtData(extractScriptJson(html, "__NUXT_DATA__")),
  );
  return asRecord(asRecord(asRecord(root?.pinia)?.jobs));
}

export function parseEJobsListPage(html: string): {
  items: UnknownRecord[];
  nextPath?: string;
} {
  const store = readJobsStore(html);
  const list = Array.isArray(store?._listItems) ? store._listItems : [];
  const next = html.match(
    /href="([^"]+)"[^>]*data-testid="b2c-jobs-pagination-next-button"/,
  );
  return {
    items: list.map(asRecord).filter((item): item is UnknownRecord => !!item),
    nextPath: next?.[1],
  };
}

export function mapEJobsJob(
  item: UnknownRecord,
  cityNames: Map<number, string>,
): CreateJobInput | null {
  const id = asId(item.id);
  const title = asString(item.title);
  const slug = asString(item.slug);
  const company = asRecord(item.company);
  const employer = asString(company?.name);
  if (!id || !title || !slug || !employer) return null;

  const jobUrl = `${EJOBS_ORIGIN}/user/locuri-de-munca/${slug}/${id}`;
  const locations = Array.isArray(item.locations)
    ? item.locations
        .map((loc) => cityNames.get(asNumber(asRecord(loc)?.cityId) ?? -1))
        .filter((name): name is string => Boolean(name))
    : [];
  const location = locations.length ? locations.join(", ") : undefined;

  return {
    source: "ejobs",
    sourceJobId: id,
    title,
    employer,
    jobUrl,
    applicationLink: jobUrl,
    location,
    locationEvidence: {
      location,
      city: locations[0],
      country: "Romania",
      source: "ejobs",
    },
    datePosted: asString(item.creationDate),
    deadline: asString(item.expirationDate),
    vacancyCount: asNumber(item.positions),
  };
}

function toWorkplaceType(value: unknown): WorkplaceType | undefined {
  const raw = asString(value)?.toLowerCase();
  if (!raw) return undefined;
  if (raw.includes("remote")) return "remote";
  if (raw.includes("hybrid")) return "hybrid";
  if (raw.includes("site") || raw.includes("office")) return "onsite";
  return undefined;
}

/** Reads the full description and work model from a job page. */
export function parseEJobsDetailPage(html: string): {
  description?: string;
  workplaceType?: WorkplaceType;
  locations?: string[];
} {
  const current = asRecord(readJobsStore(html)?._current);
  if (!current) return {};
  const descriptionHtml = asString(asRecord(current.details)?.jobDescription);
  const locations = Array.isArray(current.locationsNamesWUrl)
    ? current.locationsNamesWUrl
        .map((loc) => asString(asRecord(loc)?.name))
        .filter((name): name is string => Boolean(name))
    : undefined;
  return {
    description: descriptionHtml ? htmlToText(descriptionHtml) : undefined,
    workplaceType: toWorkplaceType(current.workModel),
    locations,
  };
}

export async function enrichEJobsJob(
  job: CreateJobInput,
  fetchImpl?: typeof fetch,
): Promise<void> {
  try {
    const page = await fetchText(job.jobUrl, { fetchImpl });
    if (page.status !== 200) return;
    const detail = parseEJobsDetailPage(page.text);
    if (detail.description) job.jobDescription = detail.description;
    if (detail.workplaceType) {
      job.workFromHomeType = detail.workplaceType;
      job.isRemote = detail.workplaceType === "remote";
      if (job.locationEvidence) {
        job.locationEvidence.workplaceType = detail.workplaceType;
        job.locationEvidence.isRemote = detail.workplaceType === "remote";
        job.locationEvidence.isHybrid = detail.workplaceType === "hybrid";
      }
    }
    if (!job.location && detail.locations?.length) {
      job.location = detail.locations.join(", ");
    }
  } catch {
    // Keep the listing without a description.
  }
}

export async function searchEJobs(args: {
  searchTerm: string;
  city?: string;
  maxJobs: number;
  maxPages?: number;
  cities: EJobsCity[];
  fetchImpl?: typeof fetch;
  shouldCancel?: () => boolean;
  delay?: () => Promise<void>;
}): Promise<CreateJobInput[]> {
  const cityNames = new Map(args.cities.map((city) => [city.id, city.name]));
  let citySlug: string | undefined;
  if (args.city) {
    const wanted = toSlug(args.city);
    citySlug =
      args.cities.find((city) => city.slug === wanted)?.slug ??
      (args.cities.length ? undefined : wanted);
  }

  const jobs: CreateJobInput[] = [];
  const seen = new Set<string>();
  let url: string | undefined = buildEJobsSearchUrl({
    searchTerm: args.searchTerm,
    citySlug,
  });

  for (let page = 1; url && page <= (args.maxPages ?? 5); page += 1) {
    if (args.shouldCancel?.()) break;
    if (page > 1) await args.delay?.();
    const response = await fetchText(url, { fetchImpl: args.fetchImpl });
    if (response.status !== 200) {
      // Keep what earlier pages found; only a failed first page is an error.
      if (page > 1) break;
      throw new Error(`eJobs search failed with status ${response.status}`);
    }
    const parsed = parseEJobsListPage(response.text);
    let added = 0;
    for (const item of parsed.items) {
      const job = mapEJobsJob(item, cityNames);
      if (!job || seen.has(job.jobUrl)) continue;
      seen.add(job.jobUrl);
      jobs.push(job);
      added += 1;
      if (jobs.length >= args.maxJobs) return jobs;
    }
    if (!added || !parsed.nextPath) break;
    url = new URL(parsed.nextPath, EJOBS_ORIGIN).toString();
  }
  return jobs;
}
