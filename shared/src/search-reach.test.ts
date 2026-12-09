import { describe, expect, it } from "vitest";
import {
  isAutoRunDue,
  localDateAndHour,
  normalizeExtraCountries,
} from "./search-reach";

describe("search reach", () => {
  it("normalises, de-duplicates and drops the main country", () => {
    expect(
      normalizeExtraCountries(
        ["Germany", "germany", "Romania", "The Netherlands", ""],
        "romania",
      ),
    ).toEqual(["germany", "netherlands"]);
  });

  it("uses Bucharest local time for the daily run", () => {
    // 04:30 UTC in December is 06:30 in Bucharest (UTC+2).
    const now = new Date("2026-12-09T04:30:00Z");
    expect(localDateAndHour(now)).toEqual({ date: "2026-12-09", hour: 6 });
    expect(isAutoRunDue({ now, hour: 6, lastRunDate: null })).toBe(true);
    expect(isAutoRunDue({ now, hour: 6, lastRunDate: "2026-12-09" })).toBe(
      false,
    );
    expect(isAutoRunDue({ now, hour: 7, lastRunDate: null })).toBe(false);
    expect(isAutoRunDue({ now, hour: null, lastRunDate: null })).toBe(false);
  });
});
