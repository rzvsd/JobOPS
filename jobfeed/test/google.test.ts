import assert from "node:assert/strict";
import { test } from "node:test";
import { runCollect } from "../src/collect.ts";
import type { SourceContext } from "../src/sources/common.ts";
import {
  googleJobs,
  parseGoogleJobs,
  parseSearchLine,
  postedAgo,
} from "../src/sources/google.ts";
import { DEFAULT_SETTINGS, Store } from "../src/store.ts";
import * as S from "./fixtures/samples.ts";

const NOW = new Date("2026-12-17T12:00:00Z");

test("Google Jobs results become jobs with the first apply link", () => {
  const jobs = parseGoogleJobs(S.GOOGLE_JOBS, "Romania", NOW);
  assert.equal(jobs.length, 1);
  const j = jobs[0];
  assert.equal(j?.url, "https://www.linkedin.com/jobs/view/123");
  assert.equal(j?.postedAt, "2026-12-14T12:00:00.000Z");
  assert.equal(j?.countryHint, undefined);
  assert.equal(j?.sourceId.length, 32);
  assert.match(j?.description ?? "", /• SAP TM/);
  assert.match(
    j?.description ?? "",
    /Apply on: LinkedIn, Kuehne\+Nagel Careers/,
  );
  assert.match(j?.description ?? "", /Listed via LinkedIn/);
});

test("a job outside the search country keeps its own place; long ids never collide", () => {
  const base = (S.GOOGLE_JOBS.jobs_results[0] ?? {}) as Record<string, unknown>;
  const longId = (city: string) =>
    Buffer.from(
      JSON.stringify({
        title: "x".repeat(300),
        company: "y".repeat(100),
        city,
      }),
    ).toString("base64");
  const json = {
    jobs_results: [
      { ...base, location: "Berlin, Germany", job_id: longId("Berlin") },
      { ...base, location: "Bucharest, Romania", job_id: longId("Bucharest") },
    ],
  };
  const jobs = parseGoogleJobs(json, "Romania", NOW);
  assert.notEqual(jobs[0]?.sourceId, jobs[1]?.sourceId);
  const s = new Store(":memory:");
  const p = s.createPersona({
    name: "R",
    keywords: ["logistics"],
    excludes: [],
    places: ["Romania"],
    remote: false,
  });
  for (const j of jobs) s.upsertJob(j, NOW);
  s.rematch();
  assert.equal(s.countJobs(), 2);
  assert.deepEqual(
    s.listJobs({ personaId: p.id }).jobs.map((j) => j.location),
    ["Bucharest, Romania"],
  );
});

test("search lines and posted-ago text", () => {
  assert.deepEqual(
    parseSearchLine('logistics OR "supply chain" @ United Kingdom'),
    { what: 'logistics OR "supply chain"', where: "United Kingdom" },
  );
  assert.deepEqual(parseSearchLine("AI engineer"), {
    what: "AI engineer",
    where: "",
  });
  assert.equal(postedAgo("12 hours ago", NOW), "2026-12-17T00:00:00.000Z");
  assert.equal(
    postedAgo("30+ days ago", NOW),
    new Date(NOW.getTime() - 30 * 86_400_000).toISOString(),
  );
  assert.ok(DEFAULT_SETTINGS.googleJobsSearches.length <= 8);
});

test("off without a key; once a day even with Run now; key never in problems", async () => {
  const s = new Store(":memory:");
  s.createPersona({
    name: "R",
    keywords: ["logistics"],
    excludes: [],
    places: ["Romania"],
    remote: false,
  });
  const calls: string[] = [];
  const fetchText: SourceContext["fetchText"] = async (url) => {
    calls.push(url);
    return { status: 200, text: JSON.stringify(S.GOOGLE_JOBS) };
  };
  let res = await runCollect(s, { sources: [googleJobs], now: NOW, fetchText });
  assert.equal(res[0]?.skipped, "off");
  s.saveSettings({
    serpapiKey: "k123",
    googleJobsSearches: ["logistics @ Romania", "AI @ Dubai"],
  });
  res = await runCollect(s, { sources: [googleJobs], now: NOW, fetchText });
  assert.equal(calls.length, 2);
  assert.ok(
    calls[0]?.includes("engine=google_jobs") &&
      calls[0].includes("location=Romania"),
  );
  assert.equal(s.listJobs({ personaId: 1 }).total, 1);
  res = await runCollect(s, {
    sources: [googleJobs],
    now: new Date(NOW.getTime() + 3_600_000),
    fetchText,
    force: true,
  });
  assert.equal(res[0]?.skipped, "ran recently");
  assert.equal(calls.length, 2);

  const quota: SourceContext["fetchText"] = async () => ({
    status: 200,
    text: JSON.stringify({ error: "Your account has run out of searches." }),
  });
  res = await runCollect(s, {
    sources: [googleJobs],
    now: new Date(NOW.getTime() + 25 * 3_600_000),
    fetchText: quota,
  });
  assert.match(res[0]?.error ?? "", /run out of searches/);
  assert.doesNotMatch(res[0]?.error ?? "", /k123/);
});
