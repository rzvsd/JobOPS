# Glossary — Job Feed

| Term | Meaning |
|---|---|
| Persona | A named set of search rules for one person (persona 1 = Razvan, persona 2 = Andreea). Holds keywords, exclude words, places and the remote switch. Edited on the Personas screen. |
| Keyword | A word or phrase that must appear (whole word, any case) in a job's title or description for the job to match. A job needs at least one. |
| Exclude word | A word that drops a job when it appears in the job's title (title only by default, see PRD open questions). |
| Place | A country, region or city a persona accepts. Regions expand to countries: `EU` = the 27 EU countries, `EMEA` = Europe + Middle East + Africa, `UAE` includes Dubai and Abu Dhabi. |
| Remote | A job marked remote by its source, or with "remote" in its location. Matches only when the persona accepts remote and the job is not limited to a place outside the persona's places. |
| Source | A site or API the feed collects from (Arbeitnow, Remotive, Working Nomads, Greenhouse, Lever, Ashby, Adzuna, eJobs, BestJobs, Google Jobs via SerpApi). |
| Job | One listing, stored once even if several sources carry it (same company + title + place). Keeps the link to the original posting. |
| Collect run | One pass over all sources. Starts at boot and every 2 hours. Stores only jobs posted in the last 14 days. |
| Match | A stored job that passes a persona's rules. Recomputed for all stored jobs when the persona changes and after every collect run. |
| New | A matched job first seen after the persona's previous visit to the page (kept in the browser). |
| Saved / Hidden / Applied | Marks the owner sets on a job, kept per persona. Saved and Applied jobs are never removed; Hidden jobs leave the default list. |
