import { beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../src/run", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../src/run")>()),
  runRomania: vi.fn(),
}));

describe("romania manifest", () => {
  beforeEach(() => vi.clearAllMocks());

  it("passes only Romanian sources and shared settings through", async () => {
    const { manifest } = await import("../src/manifest");
    const { runRomania } = await import("../src/run");
    vi.mocked(runRomania).mockResolvedValue({ success: true, jobs: [] });

    await manifest.run({
      source: "ejobs",
      selectedSources: ["ejobs", "hipo", "linkedin"],
      settings: { jobspyResultsWanted: "30", searchCities: "Timisoara" },
      searchTerms: ["procurement"],
      selectedCountry: "romania",
      getExistingJobUrls: async () => ["https://www.hipo.ro/x"],
    });

    expect(runRomania).toHaveBeenCalledWith(
      expect.objectContaining({
        sources: ["ejobs", "hipo"],
        searchTerms: ["procurement"],
        locations: ["Timisoara"],
        maxJobsPerTerm: 30,
        existingJobUrls: ["https://www.hipo.ro/x"],
      }),
    );
  });

  it("only offers its sources for Romania", async () => {
    const { manifest } = await import("../src/manifest");
    expect(manifest.providesSources).toEqual(["ejobs", "bestjobs", "hipo"]);
    expect(manifest.locationCapabilities?.hipo?.supportedCountryKeys).toEqual([
      "romania",
    ]);
  });
});
