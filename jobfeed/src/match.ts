import { locationText, type PlaceMatcher, placeMatcher } from "./places.ts";
import { normalize } from "./text.ts";
import type { JobInput, Persona } from "./types.ts";

export interface CompiledPersona {
  id: number;
  keywords: { word: string; re: RegExp }[];
  excludes: RegExp[];
  places: PlaceMatcher;
}

function wordRegex(word: string): RegExp | null {
  const w = normalize(word);
  if (!w) return null;
  const esc = w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?:^| )${esc}(?: |$)`);
}

export function compilePersona(p: Persona): CompiledPersona {
  return {
    id: p.id,
    keywords: p.keywords.flatMap((word) => {
      const re = wordRegex(word);
      return re ? [{ word, re }] : [];
    }),
    excludes: p.excludes.flatMap((w) => {
      const re = wordRegex(w);
      return re ? [re] : [];
    }),
    places: placeMatcher(p.places, p.remote),
  };
}

const REMOTE_WORD =
  /(?:^| )(?:remote|fully remote|work from home|wfh|telecommute|anywhere)(?: |$)/;

/**
 * The match rule (PRD A-02): at least one keyword in title or description, the place fits
 * (or the job is remote and the persona accepts remote), and no exclude word in the title.
 * Returns the matched keywords, or null when the job does not match.
 */
export function matchJob(job: JobInput, cp: CompiledPersona): string[] | null {
  const title = ` ${normalize(job.title)} `;
  if (cp.excludes.some((re) => re.test(title))) return null;
  const body = ` ${normalize(job.description)} `;
  const hits = cp.keywords
    .filter((k) => k.re.test(title) || k.re.test(body))
    .map((k) => k.word);
  if (hits.length === 0) return null;
  const loc = locationText(job.location, job.countryHint);
  const isRemote =
    job.remote || REMOTE_WORD.test(loc) || REMOTE_WORD.test(title);
  const placeOk = cp.places.onSite(loc) || (isRemote && cp.places.remote(loc));
  return placeOk ? hits : null;
}
