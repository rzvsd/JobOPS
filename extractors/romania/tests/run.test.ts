import { describe, expect, it, vi } from "vitest";
import { normalizeRomaniaCities, runRomania } from "../src/run";
import {
  bestjobsItem,
  EJOBS_CITIES,
  ejobsItem,
  hipoCard,
  nuxtPage,
} from "./fixtures";

function textResponse(body: string, status = 200, url = ""): Response {
  return { ok: status < 400, status, url, text: async () => body } as Response;
}

function fakeFetch(routes: Array<[RegExp, () => Response]>) {
  return vi.fn(async (input: unknown) => {
    const url = String(input);
    for (const [pattern, respond] of routes)
      if (pattern.test(url)) return respond();
    return textResponse("not found", 404, url);
  }) as unknown as typeof fetch;
}

describe("runRomania", () => {
  it("drops country names from the city list", () => {
    expect(
      normalizeRomaniaCities(["Romania", "Timisoara, Romania", "Arad"]),
    ).toEqual(["Timisoara", "Arad"]);
  });

  it("collects jobs from all three boards with descriptions", async () => {
    const fetchImpl = fakeFetch([
      [
        /ejobs\.ro\/api\/cities/,
        () => textResponse(JSON.stringify(EJOBS_CITIES)),
      ],
      [
        /ejobs\.ro\/locuri-de-munca\/timisoara\/procurement$/,
        () => textResponse(nuxtPage({ _listItems: [ejobsItem(1)] })),
      ],
      [
        /ejobs\.ro\/user\//,
        () =>
          textResponse(
            nuxtPage({
              _listItems: [],
              _current: {
                details: { jobDescription: "<p>E</p>" },
                workModel: "ONSITE",
              },
            }),
          ),
      ],
      [
        /bestjobs\.eu\/api\/proxy\/v2\/jobs/,
        () => textResponse(JSON.stringify({ items: [bestjobsItem(2)] })),
      ],
      [
        /bestjobs\.eu\/loc-de-munca\//,
        () =>
          textResponse(
            `<script id="__NEXT_DATA__">${JSON.stringify({ props: { pageProps: { job: { description: "B" } } } })}</script>`,
          ),
      ],
      [
        /hipo\.ro\/locuri-de-munca\/cautajob\/Toate-Domeniile\/Timisoara\/procurement$/,
        () => textResponse(hipoCard(3)),
      ],
      [
        /hipo\.ro\/locuri-de-munca\/cautajob\/.*\/2$/,
        () => textResponse(hipoCard(3)),
      ],
      [
        /hipo\.ro\/locuri-de-munca\/locuri_de_munca\//,
        () => textResponse("<html></html>"),
      ],
    ]);

    const result = await runRomania({
      sources: ["ejobs", "bestjobs", "hipo"],
      searchTerms: ["procurement"],
      locations: ["Timisoara"],
      requestDelayMs: 0,
      fetchImpl,
    });

    expect(result.success).toBe(true);
    expect(result.sourceErrors).toBeUndefined();
    expect(result.jobs.map((job) => job.source)).toEqual([
      "ejobs",
      "bestjobs",
      "hipo",
    ]);
    expect(result.jobs[0]).toMatchObject({
      jobDescription: "E",
      workFromHomeType: "onsite",
      location: "Timișoara, București",
    });
    expect(result.jobs[1].jobDescription).toBe("B");
    expect(result.jobs[2].jobDescription).toBeUndefined();
  });

  it("keeps working when one board fails, and skips known jobs' detail pages", async () => {
    const fetchImpl = fakeFetch([
      [
        /bestjobs\.eu\/api\/proxy\/v2\/jobs/,
        () => textResponse("blocked", 403),
      ],
      [
        /hipo\.ro\/locuri-de-munca\/cautajob\/Toate-Domeniile\/Toate-Orasele\/sap$/,
        () => textResponse(hipoCard(9)),
      ],
    ]);
    const known =
      "https://www.hipo.ro/locuri-de-munca/locuri_de_munca/9/Gamma/Buyer-9";

    const result = await runRomania({
      sources: ["bestjobs", "hipo"],
      searchTerms: ["sap"],
      existingJobUrls: [known],
      requestDelayMs: 0,
      fetchImpl,
    });

    expect(result.success).toBe(true);
    expect(result.jobs.map((job) => job.jobUrl)).toEqual([known]);
    expect(result.sourceErrors).toEqual([
      "bestjobs: BestJobs search failed with status 403",
    ]);
    expect(
      vi.mocked(fetchImpl).mock.calls.some(([url]) => String(url) === known),
    ).toBe(false);
  });

  it("fails when every board fails", async () => {
    const result = await runRomania({
      sources: ["hipo"],
      searchTerms: ["sap"],
      requestDelayMs: 0,
      fetchImpl: fakeFetch([]),
    });
    expect(result.success).toBe(false);
    expect(result.error).toContain("Hipo");
  });
});
