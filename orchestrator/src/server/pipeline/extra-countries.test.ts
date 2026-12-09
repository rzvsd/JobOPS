import { describe, expect, it, vi } from "vitest";

vi.mock("../repositories/settings", () => ({
  getSetting: vi.fn(async () =>
    JSON.stringify(["Germany", "romania", "worldwide"]),
  ),
}));

import { createLocationIntentFromLegacyInputs } from "@shared/location-domain.js";
import type { CreateJobInput, PipelineConfig } from "@shared/types";
import {
  buildExtraCountryIntent,
  discoverExtraCountries,
  readExtraCountries,
} from "./extra-countries";

const primary = createLocationIntentFromLegacyInputs({
  selectedCountry: "romania",
  searchCities: "Timisoara",
  workplaceTypes: ["remote", "hybrid", "onsite"],
});

const job = (url: string) =>
  ({
    source: "linkedin",
    title: "SAP",
    employer: "Acme",
    jobUrl: url,
  }) as CreateJobInput;

describe("extra countries", () => {
  it("reads settings without the main country", async () => {
    expect(await readExtraCountries("romania")).toEqual([
      "germany",
      "worldwide",
    ]);
  });

  it("searches only remote jobs for worldwide and drops cities", () => {
    const worldwide = buildExtraCountryIntent("worldwide", primary);
    expect(worldwide.workplaceTypes).toEqual(["remote"]);
    const germany = buildExtraCountryIntent("germany", primary);
    expect(germany.selectedCountry).toBe("germany");
    expect(germany.cityLocations).toEqual([]);
    expect(germany.workplaceTypes).toEqual(["remote", "hybrid", "onsite"]);
  });

  it("merges new jobs, skips duplicates and keeps going after a failure", async () => {
    const discover = vi
      .fn()
      .mockResolvedValueOnce({
        discoveredJobs: [job("https://a"), job("https://new")],
        sourceErrors: ["indeed: timeout"],
        pendingChallenges: [],
      })
      .mockRejectedValueOnce(new Error("No compatible sources"));

    const result = await discoverExtraCountries({
      countries: ["germany", "netherlands"],
      mergedConfig: { sources: ["linkedin"] } as unknown as PipelineConfig,
      primaryIntent: primary,
      existingJobs: [job("https://a")],
      shouldCancel: () => false,
      discover,
    });

    expect(result.jobs.map((j) => j.jobUrl)).toEqual(["https://new"]);
    expect(result.sourceErrors).toEqual([
      "Germany: indeed: timeout",
      "Netherlands: No compatible sources",
    ]);
    expect(discover).toHaveBeenCalledTimes(2);
    expect(
      discover.mock.calls[0][0].mergedConfig.locationIntent.selectedCountry,
    ).toBe("germany");
    expect(discover.mock.calls[0][0].includeWatchlist).toBe(false);
  });
});
