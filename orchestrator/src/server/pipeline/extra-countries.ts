/**
 * Searches the extra countries from settings (extraCountries) after the
 * primary country, one discovery pass per country, and merges new jobs.
 */
import { logger } from "@infra/logger";
import { createLocationIntentFromLegacyInputs } from "@shared/location-domain.js";
import { formatCountryLabel } from "@shared/location-support.js";
import {
  normalizeExtraCountries,
  REMOTE_WORLDWIDE_KEY,
} from "@shared/search-reach.js";
import type { CreateJobInput, PipelineConfig } from "@shared/types";
import * as settingsRepo from "../repositories/settings";
import { discoverJobsStep } from "./steps";

type LocationIntent = NonNullable<PipelineConfig["locationIntent"]>;
type DiscoverFn = typeof discoverJobsStep;

export function buildExtraCountryIntent(
  country: string,
  primary: LocationIntent,
): LocationIntent {
  return createLocationIntentFromLegacyInputs({
    selectedCountry: country,
    searchCities: "",
    workplaceTypes:
      country === REMOTE_WORLDWIDE_KEY ? ["remote"] : primary.workplaceTypes,
    // "worldwide" is not a real country to match against: let the remote
    // worldwide path accept remote jobs wherever they are listed.
    searchScope:
      country === REMOTE_WORLDWIDE_KEY
        ? "selected_plus_remote_worldwide"
        : "selected_only",
    matchStrictness: primary.matchStrictness,
    proximity: null,
  });
}

export async function readExtraCountries(
  primaryCountry: string | null,
): Promise<string[]> {
  const raw = await settingsRepo.getSetting("extraCountries");
  if (!raw) return [];
  try {
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed)
      ? normalizeExtraCountries(parsed.map(String), primaryCountry)
      : [];
  } catch {
    return [];
  }
}

export async function discoverExtraCountries(args: {
  countries: string[];
  mergedConfig: PipelineConfig;
  primaryIntent: LocationIntent;
  existingJobs: CreateJobInput[];
  shouldCancel: () => boolean;
  discover?: DiscoverFn;
}): Promise<{ jobs: CreateJobInput[]; sourceErrors: string[] }> {
  const discover = args.discover ?? discoverJobsStep;
  const seen = new Set(args.existingJobs.map((job) => job.jobUrl));
  const jobs: CreateJobInput[] = [];
  const sourceErrors: string[] = [];

  for (const country of args.countries) {
    if (args.shouldCancel()) break;
    const label = formatCountryLabel(country);
    try {
      const result = await discover({
        mergedConfig: {
          ...args.mergedConfig,
          locationIntent: buildExtraCountryIntent(country, args.primaryIntent),
        },
        includeWatchlist: false,
        shouldCancel: args.shouldCancel,
      });
      let added = 0;
      for (const job of result.discoveredJobs) {
        if (seen.has(job.jobUrl)) continue;
        seen.add(job.jobUrl);
        jobs.push(job);
        added += 1;
      }
      sourceErrors.push(
        ...result.sourceErrors.map((error) => `${label}: ${error}`),
      );
      if (result.pendingChallenges.length > 0) {
        sourceErrors.push(
          `${label}: skipped ${result.pendingChallenges.length} source(s) that need a browser check`,
        );
      }
      logger.info("Extra country searched", { country, added });
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);
      sourceErrors.push(`${label}: ${message}`);
      logger.warn("Extra country search failed", { country, message });
    }
  }

  return { jobs, sourceErrors };
}
