import type { CreateJobInput } from "@shared/types/jobs";
import {
  asString,
  decodeEntities,
  extractJobPostingLd,
  fetchText,
  htmlToText,
  toSlug,
} from "./common";

export const HIPO_ORIGIN = "https://www.hipo.ro";

/** Hipo city segments are title-cased ASCII, e.g. "Timisoara", "Cluj-Napoca". */
export function toHipoCity(city: string | undefined): string {
  const slug = city ? toSlug(city) : "";
  if (!slug) return "Toate-Orasele";
  return slug
    .split("-")
    .map((part) => part.charAt(0).toUpperCase() + part.slice(1))
    .join("-");
}

export function buildHipoSearchUrl(args: {
  searchTerm: string;
  city?: string;
  page?: number;
}): string {
  const page = Math.max(1, Math.floor(args.page ?? 1));
  const parts = [
    `${HIPO_ORIGIN}/locuri-de-munca/cautajob/Toate-Domeniile`,
    toHipoCity(args.city),
    toSlug(args.searchTerm),
  ];
  if (page > 1) parts.push(String(page));
  return parts.join("/");
}

function clean(text: string | undefined): string | undefined {
  if (!text) return undefined;
  const value = decodeEntities(text.replace(/<[^>]*>/g, ""))
    .replace(/\s+/g, " ")
    .trim();
  return value || undefined;
}

/** "07-12-2026" -> "2026-12-07". */
function toIsoDate(value: string | undefined): string | undefined {
  const match = value?.match(/(\d{2})-(\d{2})-(\d{4})/);
  return match ? `${match[3]}-${match[2]}-${match[1]}` : undefined;
}

export function parseHipoListPage(html: string): CreateJobInput[] {
  const chunks = html.split(/<div class="job-item\b/).slice(1);
  const jobs: CreateJobInput[] = [];

  for (const chunk of chunks) {
    const titleTag = chunk.match(/<a\b[^>]*class="job-title"[^>]*>/)?.[0];
    const href = titleTag?.match(/href="([^"]+)"/)?.[1];
    const idMatch = href?.match(/\/locuri_de_munca\/(\d+)\//);
    if (!href || !idMatch) continue;

    const title =
      clean(titleTag?.match(/title="([^"]*)"/)?.[1]) ??
      clean(chunk.match(/<h5[^>]*>([\s\S]*?)<\/h5>/)?.[1]);
    const employer = clean(
      chunk.match(
        /class="company-name"[^>]*>\s*<span[^>]*>([\s\S]*?)<\/span>/,
      )?.[1],
    );
    if (!title || !employer) continue;

    const date = chunk.match(/fa-calendar-alt[^>]*>\s*<\/i>\s*([^<]+)/)?.[1];
    const locations = [
      ...chunk.matchAll(/fa-map-marker-alt[^>]*>\s*<\/i>\s*([^<]+)/g),
    ]
      .map((match) => clean(match[1]))
      .filter((name): name is string => Boolean(name));
    const location = locations.length ? locations.join(", ") : undefined;
    const jobUrl = new URL(href, HIPO_ORIGIN).toString();

    jobs.push({
      source: "hipo",
      sourceJobId: idMatch[1],
      title,
      employer,
      jobUrl,
      applicationLink: jobUrl,
      location,
      locationEvidence: {
        location,
        city: locations[0],
        country: "Romania",
        source: "hipo",
      },
      datePosted: toIsoDate(date),
    });
  }
  return jobs;
}

/** Reads the JobPosting JSON-LD on a Hipo job page. */
export function parseHipoDetailPage(html: string): {
  description?: string;
  datePosted?: string;
  jobType?: string;
} {
  const posting = extractJobPostingLd(html);
  if (!posting) return {};
  const parts = [
    posting.description,
    posting.responsibilities,
    posting.qualifications,
  ]
    .map((part) => asString(part))
    .filter((part): part is string => Boolean(part))
    .map(htmlToText)
    .filter(Boolean);
  const employmentType = posting.employmentType;
  return {
    description: parts.length ? [...new Set(parts)].join("\n\n") : undefined,
    datePosted: asString(posting.datePosted),
    jobType: Array.isArray(employmentType)
      ? employmentType.map(asString).filter(Boolean).join(", ") || undefined
      : asString(employmentType),
  };
}

export async function enrichHipoJob(
  job: CreateJobInput,
  fetchImpl?: typeof fetch,
): Promise<void> {
  try {
    const page = await fetchText(job.jobUrl, { fetchImpl });
    if (page.status !== 200) return;
    const detail = parseHipoDetailPage(page.text);
    if (detail.description) job.jobDescription = detail.description;
    if (detail.datePosted) job.datePosted = detail.datePosted;
    if (detail.jobType) job.jobType = detail.jobType;
  } catch {
    // Keep the listing without a description.
  }
}

export async function searchHipo(args: {
  searchTerm: string;
  city?: string;
  maxJobs: number;
  maxPages?: number;
  fetchImpl?: typeof fetch;
  shouldCancel?: () => boolean;
  delay?: () => Promise<void>;
}): Promise<CreateJobInput[]> {
  const jobs: CreateJobInput[] = [];
  const seen = new Set<string>();

  for (let page = 1; page <= (args.maxPages ?? 5); page += 1) {
    if (args.shouldCancel?.()) break;
    if (page > 1) await args.delay?.();
    const url = buildHipoSearchUrl({
      searchTerm: args.searchTerm,
      city: args.city,
      page,
    });
    const response = await fetchText(url, { fetchImpl: args.fetchImpl });
    if (response.status !== 200) {
      // Keep what earlier pages found; only a failed first page is an error.
      if (page > 1) break;
      throw new Error(`Hipo search failed with status ${response.status}`);
    }
    let added = 0;
    for (const job of parseHipoListPage(response.text)) {
      if (seen.has(job.jobUrl)) continue;
      seen.add(job.jobUrl);
      jobs.push(job);
      added += 1;
      if (jobs.length >= args.maxJobs) return jobs;
    }
    // Pages past the end repeat earlier listings, so no new jobs means done.
    if (!added) break;
  }
  return jobs;
}
