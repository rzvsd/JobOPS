import type { CreateJobInput } from "@shared/types/jobs";
import { enrichBestJobsJob, searchBestJobs } from "./bestjobs";
import {
  matchesWorkplaceTypes,
  pause,
  toSlug,
  type WorkplaceType,
} from "./common";
import {
  type EJobsCity,
  enrichEJobsJob,
  loadEJobsCities,
  searchEJobs,
} from "./ejobs";
import { enrichHipoJob, searchHipo } from "./hipo";

export const ROMANIA_SOURCES = ["ejobs", "bestjobs", "hipo"] as const;
export type RomaniaSource = (typeof ROMANIA_SOURCES)[number];

const SOURCE_LABELS: Record<RomaniaSource, string> = {
  ejobs: "eJobs",
  bestjobs: "BestJobs",
  hipo: "Hipo",
};

export function isRomaniaSource(value: string): value is RomaniaSource {
  return (ROMANIA_SOURCES as readonly string[]).includes(value);
}

export interface RomaniaProgressEvent {
  type: "term_start" | "term_complete";
  termIndex: number;
  termTotal: number;
  searchTerm: string;
  jobsFoundTerm?: number;
}

export interface RunRomaniaOptions {
  sources: RomaniaSource[];
  searchTerms?: string[];
  /** City names such as "Timisoara". Empty means the whole country. */
  locations?: string[];
  workplaceTypes?: WorkplaceType[];
  maxJobsPerTerm?: number;
  existingJobUrls?: string[];
  fetchDescriptions?: boolean;
  /** Pause between requests to the same site, in milliseconds. */
  requestDelayMs?: number;
  onProgress?: (event: RomaniaProgressEvent) => void;
  shouldCancel?: () => boolean;
  fetchImpl?: typeof fetch;
}

export interface RomaniaResult {
  success: boolean;
  jobs: CreateJobInput[];
  error?: string;
  sourceErrors?: string[];
}

const COUNTRY_WORDS = new Set(["romania", "ro", "worldwide", "remote"]);

export function normalizeRomaniaCities(
  locations: string[] | undefined,
): string[] {
  const cities = (locations ?? [])
    .map((location) => location.split(",")[0]?.trim() ?? "")
    .filter((city) => city && !COUNTRY_WORDS.has(toSlug(city)));
  return [...new Set(cities)];
}

async function searchSource(
  source: RomaniaSource,
  args: {
    searchTerm: string;
    city?: string;
    maxJobs: number;
    ejobsCities: EJobsCity[];
    fetchImpl?: typeof fetch;
    shouldCancel?: () => boolean;
    delay: () => Promise<void>;
  },
): Promise<CreateJobInput[]> {
  switch (source) {
    case "ejobs":
      return searchEJobs({ ...args, cities: args.ejobsCities });
    case "bestjobs":
      return searchBestJobs(args);
    case "hipo":
      return searchHipo(args);
  }
}

async function enrich(
  source: RomaniaSource,
  job: CreateJobInput,
  fetchImpl?: typeof fetch,
): Promise<void> {
  switch (source) {
    case "ejobs":
      return enrichEJobsJob(job, fetchImpl);
    case "bestjobs":
      return enrichBestJobsJob(job, fetchImpl);
    case "hipo":
      return enrichHipoJob(job, fetchImpl);
  }
}

export async function runRomania(
  options: RunRomaniaOptions,
): Promise<RomaniaResult> {
  const sources = options.sources.filter(isRomaniaSource);
  if (!sources.length) return { success: true, jobs: [] };

  const searchTerms = options.searchTerms?.length
    ? options.searchTerms
    : ["software engineer"];
  const maxJobsPerTerm = Number.isFinite(options.maxJobsPerTerm)
    ? Math.max(1, Math.floor(options.maxJobsPerTerm as number))
    : 50;
  const cities = normalizeRomaniaCities(options.locations);
  const locations: Array<string | undefined> = cities.length
    ? cities
    : [undefined];
  const maxJobsPerSearch = Math.max(
    1,
    Math.ceil(maxJobsPerTerm / locations.length),
  );
  const existingUrls = new Set(options.existingJobUrls ?? []);
  const fetchDescriptions = options.fetchDescriptions ?? true;
  const delayMs = options.requestDelayMs ?? 750;
  const delay = () => pause(delayMs);

  const ejobsCities = sources.includes("ejobs")
    ? await loadEJobsCities(options.fetchImpl)
    : [];

  const jobs: CreateJobInput[] = [];
  const seenUrls = new Set<string>();
  const sourceErrors: string[] = [];
  const failedSources = new Set<RomaniaSource>();

  for (const [index, searchTerm] of searchTerms.entries()) {
    if (options.shouldCancel?.()) break;
    const termIndex = index + 1;
    options.onProgress?.({
      type: "term_start",
      termIndex,
      termTotal: searchTerms.length,
      searchTerm,
    });

    let jobsFoundTerm = 0;
    for (const source of sources) {
      for (const city of locations) {
        if (options.shouldCancel?.()) break;
        let found: CreateJobInput[];
        try {
          found = await searchSource(source, {
            searchTerm,
            city,
            maxJobs: maxJobsPerSearch,
            ejobsCities,
            fetchImpl: options.fetchImpl,
            shouldCancel: options.shouldCancel,
            delay,
          });
        } catch (error) {
          failedSources.add(source);
          const message =
            error instanceof Error ? error.message : String(error);
          sourceErrors.push(`${source}: ${message}`);
          continue;
        }

        for (const job of found) {
          if (seenUrls.has(job.jobUrl)) continue;
          if (!matchesWorkplaceTypes(job, options.workplaceTypes)) continue;
          seenUrls.add(job.jobUrl);
          if (
            fetchDescriptions &&
            !existingUrls.has(job.jobUrl) &&
            !options.shouldCancel?.()
          ) {
            await delay();
            await enrich(source, job, options.fetchImpl);
            if (!matchesWorkplaceTypes(job, options.workplaceTypes)) continue;
          }
          jobs.push(job);
          jobsFoundTerm += 1;
        }
        await delay();
      }
    }

    options.onProgress?.({
      type: "term_complete",
      termIndex,
      termTotal: searchTerms.length,
      searchTerm,
      jobsFoundTerm,
    });
  }

  if (failedSources.size === sources.length && jobs.length === 0) {
    return {
      success: false,
      jobs: [],
      error: `All Romanian sources failed (${sources.map((s) => SOURCE_LABELS[s]).join(", ")})`,
      sourceErrors,
    };
  }
  return {
    success: true,
    jobs,
    sourceErrors: sourceErrors.length ? sourceErrors : undefined,
  };
}
