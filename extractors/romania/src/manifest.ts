import { resolveSearchCities } from "@shared/search-cities.js";
import type {
  ExtractorManifest,
  ExtractorProgressEvent,
} from "@shared/types/extractors";
import { isRomaniaSource, type RomaniaProgressEvent, runRomania } from "./run";

const ROMANIA_COUNTRY_KEYS = ["romania"] as const;

function toProgress(event: RomaniaProgressEvent): ExtractorProgressEvent {
  const complete = event.type === "term_complete";
  return {
    phase: "list",
    termsProcessed: complete ? event.termIndex : event.termIndex - 1,
    termsTotal: event.termTotal,
    currentUrl: event.searchTerm,
    jobPagesEnqueued: complete ? event.jobsFoundTerm : undefined,
    jobPagesProcessed: complete ? event.jobsFoundTerm : undefined,
    detail: complete
      ? `Romania: completed ${event.termIndex}/${event.termTotal} (${event.searchTerm}) with ${event.jobsFoundTerm ?? 0} jobs`
      : `Romania: term ${event.termIndex}/${event.termTotal} (${event.searchTerm})`,
  };
}

export const manifest: ExtractorManifest = {
  id: "romania",
  displayName: "Romanian job boards",
  providesSources: ["ejobs", "bestjobs", "hipo"],
  locationCapabilities: {
    ejobs: { supportedCountryKeys: ROMANIA_COUNTRY_KEYS },
    bestjobs: { supportedCountryKeys: ROMANIA_COUNTRY_KEYS },
    hipo: { supportedCountryKeys: ROMANIA_COUNTRY_KEYS },
  },
  async run(context) {
    if (context.shouldCancel?.()) return { success: true, jobs: [] };

    const parsedLimit = context.settings.jobspyResultsWanted
      ? Number.parseInt(context.settings.jobspyResultsWanted, 10)
      : Number.NaN;
    const existingJobUrls = await context.getExistingJobUrls?.();
    const result = await runRomania({
      sources: context.selectedSources.filter(isRomaniaSource),
      searchTerms: context.searchTerms,
      locations: resolveSearchCities({
        list: context.sourceLocationPlan?.requestedCities,
        single:
          context.settings.searchCities ?? context.settings.jobspyLocation,
      }),
      workplaceTypes: context.settings.workplaceTypes
        ? JSON.parse(context.settings.workplaceTypes)
        : undefined,
      maxJobsPerTerm: Number.isFinite(parsedLimit) ? parsedLimit : 50,
      existingJobUrls,
      shouldCancel: context.shouldCancel,
      onProgress: (event) => {
        if (!context.shouldCancel?.()) context.onProgress?.(toProgress(event));
      },
    });

    return result.success
      ? { success: true, jobs: result.jobs, sourceErrors: result.sourceErrors }
      : {
          success: false,
          jobs: [],
          error: result.error,
          sourceErrors: result.sourceErrors,
        };
  },
};

export default manifest;
