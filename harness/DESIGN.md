# Design — Job Feed page

- One page, three views from a top bar: **Feed** (default), **Personas**, **Settings**. Persona picker in the bar.
- Calm, dense, readable: system font, light background, one accent colour (teal), dark mode via
  `prefers-color-scheme`. Works on a phone (single column under 700 px).
- Feed: filter row (search text, keyword, place, source, posted within, view: All / New / Saved / Applied /
  Hidden) and a count. Each job is a card: title (bold), company · place · source · posted age, `NEW` badge,
  matched keyword chips, buttons Save / Hide / Applied, and **Apply ↗** opening the original posting in a new tab.
  Clicking the card opens the description below it (plain text, no HTML from sources).
- Personas: list + form (name, keywords, exclude words, places as comma lists; remote switch). Save re-filters.
- Settings: Adzuna app id + key, Greenhouse / Lever / Ashby company lists, "Run now", last runs per source.
