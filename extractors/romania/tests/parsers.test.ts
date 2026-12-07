import { describe, expect, it } from "vitest";
import {
  buildBestJobsSearchUrl,
  mapBestJobsJob,
  parseBestJobsDetailPage,
  parseBestJobsListResponse,
} from "../src/bestjobs";
import { htmlToText, toSlug, unflattenNuxtData } from "../src/common";
import {
  buildEJobsSearchUrl,
  mapEJobsJob,
  parseEJobsCities,
  parseEJobsDetailPage,
  parseEJobsListPage,
} from "../src/ejobs";
import {
  buildHipoSearchUrl,
  parseHipoDetailPage,
  parseHipoListPage,
  toHipoCity,
} from "../src/hipo";
import {
  bestjobsItem,
  EJOBS_CITIES,
  ejobsItem,
  flattenNuxt,
  hipoCard,
  nuxtPage,
} from "./fixtures";

describe("common helpers", () => {
  it("slugs Romanian text", () => {
    expect(toSlug("Timișoara")).toBe("timisoara");
    expect(toSlug("Supply Chain / SAP")).toBe("supply-chain-sap");
  });

  it("unflattens Nuxt payloads, including shared references", () => {
    const shared = { name: "x" };
    const data = flattenNuxt({ a: shared, list: [1, "two"] });
    expect(unflattenNuxtData(data)).toEqual({
      a: { name: "x" },
      list: [1, "two"],
    });
    expect(unflattenNuxtData("nope")).toBeUndefined();
  });

  it("turns description HTML into text", () => {
    expect(
      htmlToText("<p>Hello&nbsp;<b>there</b></p><ul><li>One</li></ul>"),
    ).toBe("Hello there\n\n- One");
  });
});

describe("eJobs", () => {
  const cities = parseEJobsCities(EJOBS_CITIES);
  const names = new Map(cities.map((c) => [c.id, c.name]));

  it("parses the city list", () => {
    expect(cities).toEqual([
      { id: 1, slug: "bucuresti", name: "București" },
      { id: 34, slug: "timisoara", name: "Timișoara" },
      { id: 21, slug: "iasi", name: "Iași (Iași)" },
    ]);
  });

  it("builds search URLs with city and page", () => {
    expect(
      buildEJobsSearchUrl({
        searchTerm: "Supply Chain",
        citySlug: "timisoara",
      }),
    ).toBe("https://www.ejobs.ro/locuri-de-munca/timisoara/supply-chain");
    expect(buildEJobsSearchUrl({ searchTerm: "sap", page: 3 })).toBe(
      "https://www.ejobs.ro/locuri-de-munca/sap/pagina3",
    );
  });

  it("reads listings and the next-page link", () => {
    const html = nuxtPage(
      { _listItems: [ejobsItem(1), ejobsItem(2)] },
      '<a href="/locuri-de-munca/sap/pagina2" class="x" data-testid="b2c-jobs-pagination-next-button">Next</a>',
    );
    const page = parseEJobsListPage(html);
    expect(page.items).toHaveLength(2);
    expect(page.nextPath).toBe("/locuri-de-munca/sap/pagina2");
  });

  it("maps a listing", () => {
    expect(mapEJobsJob(ejobsItem(99), names)).toMatchObject({
      source: "ejobs",
      sourceJobId: "99",
      title: "Procurement Specialist 99",
      employer: "Acme SRL",
      jobUrl:
        "https://www.ejobs.ro/user/locuri-de-munca/procurement-specialist/99",
      location: "Timișoara, București",
      datePosted: "2026-12-07T05:00:00+02:00",
      deadline: "2026-12-16T00:00:00Z",
      vacancyCount: 2,
    });
    expect(mapEJobsJob({ id: 1 }, names)).toBeNull();
  });

  it("reads the description and work model from a job page", () => {
    const html = nuxtPage({
      _listItems: [],
      _current: {
        details: { jobDescription: "<p>Buy things</p>" },
        workModel: "HYBRID",
        locationsNamesWUrl: [{ name: "Timișoara", url: "/x" }],
      },
    });
    expect(parseEJobsDetailPage(html)).toEqual({
      description: "Buy things",
      workplaceType: "hybrid",
      locations: ["Timișoara"],
    });
  });
});

describe("BestJobs", () => {
  it("builds the API URL", () => {
    const url = new URL(
      buildBestJobsSearchUrl({
        searchTerm: "procurement",
        citySlug: "timisoara",
        cursor: "abc",
      }),
    );
    expect(url.pathname).toBe("/api/proxy/v2/jobs");
    expect(url.searchParams.get("keyword")).toBe("procurement");
    expect(url.searchParams.getAll("location[]")).toEqual(["timisoara"]);
    expect(url.searchParams.get("cursor")).toBe("abc");
  });

  it("maps listings and prefers the employer's own apply link", () => {
    expect(mapBestJobsJob(bestjobsItem(5))).toMatchObject({
      source: "bestjobs",
      jobUrl: "https://www.bestjobs.eu/loc-de-munca/buyer-5",
      applicationLink: "https://www.bestjobs.eu/loc-de-munca/buyer-5",
      employer: "Beta Systems",
      location: "Timișoara",
      salary: "1600 - 1800 (estimated)",
      workFromHomeType: "hybrid",
    });
    expect(
      mapBestJobsJob(
        bestjobsItem(6, {
          hasOwnApplyUrl: true,
          ownApplyUrl: "https://careers.beta.com/6",
        }),
      )?.applicationLink,
    ).toBe("https://careers.beta.com/6");
    expect(mapBestJobsJob(bestjobsItem(7, { active: false }))).toBeNull();
  });

  it("parses list responses and rejects bad payloads", () => {
    const parsed = parseBestJobsListResponse({
      items: [bestjobsItem(1)],
      nextCursor: "n",
    });
    expect(parsed.items).toHaveLength(1);
    expect(parsed.nextCursor).toBe("n");
    expect(() => parseBestJobsListResponse({})).toThrow();
  });

  it("reads the description from __NEXT_DATA__", () => {
    const html = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify(
      {
        props: { pageProps: { job: { description: "<p>Negotiate</p>" } } },
      },
    )}</script>`;
    expect(parseBestJobsDetailPage(html).description).toBe("Negotiate");
  });
});

describe("Hipo", () => {
  it("builds search URLs", () => {
    expect(toHipoCity("cluj napoca")).toBe("Cluj-Napoca");
    expect(toHipoCity(undefined)).toBe("Toate-Orasele");
    expect(
      buildHipoSearchUrl({
        searchTerm: "supply chain",
        city: "Timișoara",
        page: 2,
      }),
    ).toBe(
      "https://www.hipo.ro/locuri-de-munca/cautajob/Toate-Domeniile/Timisoara/supply-chain/2",
    );
  });

  it("parses job cards", () => {
    const jobs = parseHipoListPage(
      `<main>${hipoCard(274016)}${hipoCard(274017, "SAP MM Consultant", "Arad")}</main>`,
    );
    expect(jobs).toHaveLength(2);
    expect(jobs[0]).toMatchObject({
      source: "hipo",
      sourceJobId: "274016",
      title: "Buyer 274016",
      employer: "Gamma & Co",
      jobUrl:
        "https://www.hipo.ro/locuri-de-munca/locuri_de_munca/274016/Gamma/Buyer-274016",
      location: "Timisoara",
      datePosted: "2026-12-07",
    });
    expect(jobs[1].location).toBe("Arad");
  });

  it("reads JobPosting JSON-LD", () => {
    const html = `<script type="application/ld+json">${JSON.stringify({
      "@context": "https://schema.org",
      "@type": "JobPosting",
      description: "<p>About the role</p>",
      responsibilities: "<ul><li>Buy</li></ul>",
      datePosted: "2026-12-07",
      employmentType: ["FULL_TIME"],
    })}</script>`;
    expect(parseHipoDetailPage(html)).toEqual({
      description: "About the role\n\n- Buy",
      datePosted: "2026-12-07",
      jobType: "FULL_TIME",
    });
  });
});
