// Small samples shaped like each source's public JSON (checked Dec 2026).

export const ARBEITNOW = {
  data: [
    {
      slug: "ai-specialist-erfurt-1",
      company_name: "Acme GmbH",
      title: "AI Specialist",
      description: "<p>Build <strong>AI</strong> tools.</p>",
      remote: false,
      url: "https://www.arbeitnow.com/jobs/acme/ai-specialist-erfurt-1",
      tags: ["AI"],
      job_types: ["full time"],
      location: "Erfurt",
      created_at: 1797373831,
    },
    {
      slug: "old-1",
      company_name: "Old AG",
      title: "Logistics Clerk",
      description: "",
      remote: false,
      url: "https://www.arbeitnow.com/jobs/old/old-1",
      tags: [],
      job_types: [],
      location: "Berlin",
      created_at: 1700000000,
    },
  ],
  links: { next: null },
};

export const REMOTIVE = {
  "job-count": 1,
  jobs: [
    {
      id: 101,
      url: "https://remotive.com/remote-jobs/ai/ml-engineer-101",
      title: "ML Engineer",
      company_name: "Remote Co",
      category: "AI / ML",
      job_type: "full_time",
      publication_date: "2026-12-15T10:00:00",
      candidate_required_location: "Europe",
      salary: "",
      description: "<p>LLM work with AI.</p>",
    },
  ],
};

export const WORKING_NOMADS = [
  {
    url: "https://www.workingnomads.com/jobs/supply-chain-analyst-acme",
    title: "Supply Chain Analyst",
    description: "<ul><li>Logistics</li></ul>",
    company_name: "Acme",
    category_name: "Operations",
    tags: "logistics,sap",
    location: "EMEA",
    pub_date: "2026-12-16T02:51:56-05:00",
  },
];

export const GREENHOUSE = {
  jobs: [
    {
      id: 4001,
      title: "Applied AI Engineer",
      company_name: "Anthropic",
      absolute_url: "https://job-boards.greenhouse.io/anthropic/jobs/4001",
      location: { name: "London, UK | Remote-Friendly" },
      updated_at: "2026-12-14T11:17:24-04:00",
      first_published: "2026-12-10T11:17:24-04:00",
      content:
        "&lt;p&gt;Work on &lt;b&gt;AI&lt;/b&gt; &amp;amp; more&lt;/p&gt;",
    },
  ],
};

export const LEVER = [
  {
    id: "abc-1",
    text: "Logistics Analyst",
    hostedUrl: "https://jobs.lever.co/acme/abc-1",
    createdAt: 1797300000000,
    categories: {
      location: "Bucharest",
      commitment: "Full-time",
      team: "Ops",
      allLocations: ["Bucharest", "Cluj"],
    },
    country: "RO",
    workplaceType: "hybrid",
    openingPlain: "Join us.",
    descriptionPlain: "Freight forwarding role.",
    additionalPlain: "",
  },
];

export const ASHBY = {
  jobs: [
    {
      id: "x1",
      title: "Solutions Engineer, AI",
      location: "Dubai",
      secondaryLocations: [{ location: "Abu Dhabi" }],
      publishedAt: "2026-12-12T09:00:00.000+00:00",
      isListed: true,
      isRemote: null,
      workplaceType: "OnSite",
      address: { postalAddress: { addressCountry: "United Arab Emirates" } },
      jobUrl: "https://jobs.ashbyhq.com/openai/x1",
      descriptionPlain: "AI deployments in the Gulf.",
    },
    {
      id: "x2",
      title: "Hidden",
      location: "SF",
      isListed: false,
      publishedAt: "2026-12-12T09:00:00Z",
      jobUrl: "https://jobs.ashbyhq.com/openai/x2",
    },
  ],
};

export const ADZUNA = {
  results: [
    {
      id: "5001",
      title: "<strong>SAP</strong> Logistics Consultant",
      company: { display_name: "Beta Ltd" },
      location: { display_name: "Manchester, Greater Manchester" },
      redirect_url: "https://www.adzuna.co.uk/jobs/land/ad/5001",
      description: "SAP EWM rollout…",
      created: "2026-12-15T08:00:00Z",
    },
  ],
};

/** Flattens a value into Nuxt 3 `__NUXT_DATA__` form (as in extractors/romania tests). */
export function flattenNuxt(value: unknown): unknown[] {
  const out: unknown[] = [];
  const walk = (v: unknown): number => {
    const index = out.length;
    if (Array.isArray(v)) {
      out.push(null);
      out[index] = v.map(walk);
    } else if (v && typeof v === "object") {
      out.push(null);
      const rec: Record<string, number> = {};
      for (const [k, child] of Object.entries(v)) rec[k] = walk(child);
      out[index] = rec;
    } else {
      out.push(v);
    }
    return index;
  };
  out.push(["ShallowReactive", 1]);
  walk(value);
  return out;
}

export function nuxtPage(jobsStore: Record<string, unknown>): string {
  const data = flattenNuxt({ data: {}, state: {}, pinia: { jobs: jobsStore } });
  return `<html><body><script type="application/json" id="__NUXT_DATA__">${JSON.stringify(data)}</script></body></html>`;
}

export const EJOBS_CITIES = [
  [1, "bucuresti", 10, "București"],
  [34, "timisoara", 44, "Timișoara"],
];

export const EJOBS_LIST = nuxtPage({
  _listItems: [
    {
      id: 77,
      title: "Specialist Logistica",
      company: { name: "Gamma SRL" },
      locations: [{ cityId: 34 }],
      creationDate: "2026-12-14T05:00:00+02:00",
      slug: "specialist-logistica",
    },
  ],
});

export const EJOBS_DETAIL = nuxtPage({
  _current: {
    details: { jobDescription: "<p>Coordonare transport, SAP.</p>" },
    workModel: "Remote",
  },
});

export const BESTJOBS_LIST = {
  items: [
    {
      id: "900",
      slug: "buyer-900",
      title: "Supply Chain Buyer",
      companyName: "Delta",
      locations: [{ name: "Timișoara" }],
      active: true,
      workMode: "hybrid",
    },
  ],
  nextCursor: "",
};

export const BESTJOBS_DETAIL = `<script id="__NEXT_DATA__" type="application/json">${JSON.stringify({ props: { pageProps: { job: { description: "<p>Procurement and logistics.</p>" } } } })}</script>`;

export const GOOGLE_JOBS = {
  search_metadata: { status: "Success" },
  jobs_results: [
    {
      title: "Logistics Coordinator",
      company_name: "Kuehne+Nagel",
      location: "Bucharest, Romania",
      via: "LinkedIn",
      description: "Coordinate freight forwarding operations.",
      job_highlights: [
        { title: "Qualifications", items: ["SAP TM", "English"] },
      ],
      job_id: "eyJqb2JfdGl0bGUiOiJMb2dpc3RpY3MifQ==",
      detected_extensions: {
        posted_at: "3 days ago",
        schedule_type: "Full-time",
      },
      apply_options: [
        { title: "LinkedIn", link: "https://www.linkedin.com/jobs/view/123" },
        {
          title: "Kuehne+Nagel Careers",
          link: "https://jobs.kuehne-nagel.com/123",
        },
      ],
      share_link: "https://www.google.com/search?ibp=htl;jobs#htidocid=abc",
    },
    { title: "No link", company_name: "X", location: "Bucharest" },
  ],
  serpapi_pagination: { next_page_token: "tok" },
};
