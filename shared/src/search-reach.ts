/**
 * Search reach: extra countries searched on every pipeline run on top of the
 * primary country, and the daily automatic run.
 */
import { normalizeCountryKey } from "./location-support.js";

export const MAX_EXTRA_COUNTRIES = 40;

/** Country key that makes a run search remote jobs open worldwide. */
export const REMOTE_WORLDWIDE_KEY = "worldwide";

export const COUNTRY_GROUPS = [
  {
    id: "remote-worldwide",
    label: "Remote worldwide",
    countries: [REMOTE_WORLDWIDE_KEY],
  },
  {
    id: "dach",
    label: "Germany, Austria, Switzerland",
    countries: ["germany", "austria", "switzerland"],
  },
  {
    id: "benelux",
    label: "Netherlands, Belgium, Luxembourg",
    countries: ["netherlands", "belgium", "luxembourg"],
  },
  {
    id: "nordics",
    label: "Nordics",
    countries: ["sweden", "denmark", "finland", "norway"],
  },
  {
    id: "western-europe",
    label: "Western Europe",
    countries: ["france", "ireland", "spain", "portugal", "italy"],
  },
  {
    id: "central-eastern-europe",
    label: "Central & Eastern Europe",
    countries: [
      "poland",
      "czech republic",
      "hungary",
      "slovakia",
      "bulgaria",
      "croatia",
      "slovenia",
    ],
  },
  {
    id: "uk-us",
    label: "UK & US (sponsorship usually needed)",
    countries: ["united kingdom", "usa"],
  },
] as const;

export type CountryGroupId = (typeof COUNTRY_GROUPS)[number]["id"];

/** Normalises, de-duplicates and drops the primary country. */
export function normalizeExtraCountries(
  values: readonly string[] | null | undefined,
  primaryCountry?: string | null,
): string[] {
  const primary = normalizeCountryKey(primaryCountry ?? "");
  const seen = new Set<string>();
  const result: string[] = [];
  for (const value of values ?? []) {
    const key = normalizeCountryKey(value);
    if (!key || key === primary || seen.has(key)) continue;
    seen.add(key);
    result.push(key);
    if (result.length >= MAX_EXTRA_COUNTRIES) break;
  }
  return result;
}

export const AUTO_RUN_TIME_ZONE = "Europe/Bucharest";

/** Local date (YYYY-MM-DD) and hour in the given time zone. */
export function localDateAndHour(
  now: Date,
  timeZone: string = AUTO_RUN_TIME_ZONE,
): { date: string; hour: number } {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    hourCycle: "h23",
  }).formatToParts(now);
  const get = (type: string) =>
    parts.find((part) => part.type === type)?.value ?? "";
  return {
    date: `${get("year")}-${get("month")}-${get("day")}`,
    hour: Number.parseInt(get("hour"), 10) % 24,
  };
}

/** True when the daily run is due: right hour or later, not yet run today. */
export function isAutoRunDue(args: {
  now: Date;
  hour: number | null;
  lastRunDate: string | null;
  timeZone?: string;
}): boolean {
  if (args.hour == null) return false;
  const local = localDateAndHour(args.now, args.timeZone);
  return local.hour >= args.hour && args.lastRunDate !== local.date;
}
