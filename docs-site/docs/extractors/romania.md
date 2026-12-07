---
id: romania
title: Romanian Job Boards Extractor
description: eJobs, BestJobs and Hipo discovery for jobs in Romania, integrated into automatic pipeline runs.
sidebar_position: 12
---

## What it is

Original websites: [eJobs](https://www.ejobs.ro/), [BestJobs](https://www.bestjobs.eu/), [Hipo](https://www.hipo.ro/)

One extractor package (`extractors/romania`) that provides three sources: `ejobs`, `bestjobs` and `hipo`. No account or API key is required for any of them.

- **eJobs**: reads the server-rendered search page (`/locuri-de-munca/{city}/{keyword}`), decodes its embedded `__NUXT_DATA__` payload, and follows the next-page link. City IDs are resolved through `GET /api/cities`.
- **BestJobs**: calls the site's public search API (`GET /api/proxy/v2/jobs?keyword=...&location[]=...`) and pages with its `nextCursor`.
- **Hipo**: parses the job cards on `/locuri-de-munca/cautajob/Toate-Domeniile/{City}/{keyword}` and reads full descriptions from each job page's `JobPosting` JSON-LD.

## Why it exists

JobSpy covers LinkedIn, Indeed and Glassdoor in Romania, but many Romanian employers only post on local boards. These three are the largest ones for office, engineering, procurement and logistics roles.

## How to use it

1. Open **Jobs > Find jobs** and build or enter your search.
2. Select **Romania** as the country, and optionally one or more cities such as `Timisoara`.
3. Enable **eJobs**, **BestJobs** and/or **Hipo** under sources.
4. Select **Run search**.

Defaults and constraints:

- The sources are offered only when the selected country is Romania.
- Each search term is searched separately on each site, and each selected city is searched separately. With no city, the whole country is searched. The shared result limit is split across cities.
- City names may be written with or without diacritics (`Timișoara` or `Timisoara`). On eJobs a city that is not in its city list is dropped and the whole country is searched instead.
- Search terms become URL slugs on eJobs and Hipo (`supply chain` -> `supply-chain`).
- Each search reads at most 5 result pages. Requests run one at a time with a 750 ms pause between them.
- For each new job, the job page is fetched once for the full description (and the work model on eJobs). Jobs already stored are not fetched again.
- BestJobs returns open jobs first and closed ("passive") ones after; closed jobs are skipped and paging stops at the first page with none open.
- On BestJobs, when the employer has its own application page, that page is used as the application link.
- If one site fails, the others still return jobs and the failure is reported as a source error.

## Common problems

### The sources do not appear under Sources

- Check that the selected country is Romania.
- Check `GET /api/ejobs/health`, `GET /api/bestjobs/health` and `GET /api/hipo/health`.

### A site returns no jobs or fails

- These readers depend on each site's page structure. If a site redesigns its pages, the matching reader needs updating. The unit tests in `extractors/romania/tests` describe the shapes each reader expects.
- A `403` or `429` from a site usually means it is rate limiting the server. Lower the result limit or run searches less often.

## Related pages

- [Extractors Overview](/docs/next/extractors/overview)
- [JobSpy Extractor](/docs/next/extractors/jobspy)
- [Add an Extractor](/docs/next/workflows/add-an-extractor)
