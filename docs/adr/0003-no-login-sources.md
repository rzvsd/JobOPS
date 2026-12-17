# 0003 — Version 1 uses only sources that need no login

- Status: accepted (2026-12-16, owner in grill)
- Decision: Public JSON APIs only: Arbeitnow, Remotive, Working Nomads, Greenhouse / Lever / Ashby company
  boards (company list editable on the page), Adzuna (free key pasted on the page), eJobs and BestJobs (their
  public JSON endpoints, as in `extractors/romania`). LinkedIn and Indeed are out: they block collectors and
  their terms forbid it.
- Consequences: Coverage is broad for the EU, US, remote and Romania, thinner for the UAE. Each source is one
  file with one parse function tested on a saved sample, so adding a source later is small.

## Amendment (2026-12-17, owner)
- Add Google Jobs through SerpApi's `google_jobs` engine for LinkedIn / Indeed / Glassdoor coverage. The feed
  calls SerpApi's API with the owner's free key; it never reads LinkedIn or Indeed itself. Free plan: 250
  searches a month, so the source runs once a day, at most 8 searches (default 6, about 186 a month), and
  "Run now" does not bypass that. Off until a key is saved in Settings.
