import assert from "node:assert/strict";
import { test } from "node:test";
import {
  adzunaWords,
  parseAdzuna,
  parseArbeitnow,
  parseAshby,
  parseGreenhouse,
  parseLever,
  parseRemotive,
  parseWorkingNomads,
} from "../src/sources/apis.ts";
import {
  parseBestJobsDetail,
  parseBestJobsList,
  parseEJobsCities,
  parseEJobsDetail,
  parseEJobsList,
} from "../src/sources/romania.ts";
import * as S from "./fixtures/samples.ts";

const NOW = new Date("2026-12-16T12:00:00Z");

test("Arbeitnow", () => {
  const [a] = parseArbeitnow(S.ARBEITNOW, NOW);
  assert.equal(a?.title, "AI Specialist");
  assert.equal(a?.company, "Acme GmbH");
  assert.equal(a?.description, "Build AI tools.");
  assert.equal(a?.postedAt, new Date(1797373831 * 1000).toISOString());
  assert.match(a?.url ?? "", /^https:\/\/www\.arbeitnow\.com\//);
});

test("Remotive", () => {
  const [r] = parseRemotive(S.REMOTIVE, NOW);
  assert.equal(r?.location, "Remote - Europe");
  assert.equal(r?.remote, true);
  assert.equal(r?.sourceId, "101");
});

test("Working Nomads", () => {
  const [w] = parseWorkingNomads(S.WORKING_NOMADS, NOW);
  assert.equal(w?.sourceId, "supply-chain-analyst-acme");
  assert.equal(w?.location, "Remote - EMEA");
  assert.equal(w?.description, "• Logistics");
});

test("Greenhouse (escaped HTML content)", () => {
  const [g] = parseGreenhouse(S.GREENHOUSE, "anthropic", NOW);
  assert.equal(g?.sourceId, "anthropic-4001");
  assert.equal(g?.description, "Work on AI & more");
  assert.equal(g?.location, "London, UK | Remote-Friendly");
  assert.equal(g?.postedAt, "2026-12-10T15:17:24.000Z");
});

test("Lever", () => {
  const [l] = parseLever(S.LEVER, "acme", NOW);
  assert.equal(l?.title, "Logistics Analyst");
  assert.equal(l?.location, "Bucharest | Cluj");
  assert.match(l?.description ?? "", /Freight forwarding/);
});

test("Ashby skips unlisted jobs", () => {
  const jobs = parseAshby(S.ASHBY, "openai", NOW);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0]?.location, "Dubai | Abu Dhabi");
  assert.equal(jobs[0]?.countryHint, "United Arab Emirates");
});

test("Adzuna", () => {
  const [z] = parseAdzuna(S.ADZUNA, "gb", NOW);
  assert.equal(z?.title, "SAP Logistics Consultant");
  assert.equal(z?.countryHint, "United Kingdom");
  assert.equal(adzunaWords(["AI", "supply chain", "ai"]), "ai supply chain");
});

test("eJobs list and detail", () => {
  const [e] = parseEJobsList(
    S.EJOBS_LIST,
    parseEJobsCities(S.EJOBS_CITIES),
    NOW,
  );
  assert.equal(e?.location, "Timișoara");
  assert.equal(
    e?.url,
    "https://www.ejobs.ro/user/locuri-de-munca/specialist-logistica/77",
  );
  const d = parseEJobsDetail(S.EJOBS_DETAIL);
  assert.equal(d.description, "Coordonare transport, SAP.");
  assert.equal(d.remote, true);
});

test("BestJobs list and detail", () => {
  const { jobs } = parseBestJobsList(S.BESTJOBS_LIST, NOW);
  assert.equal(jobs[0]?.url, "https://www.bestjobs.eu/loc-de-munca/buyer-900");
  assert.equal(jobs[0]?.postedAt, NOW.toISOString());
  assert.equal(
    parseBestJobsDetail(S.BESTJOBS_DETAIL),
    "Procurement and logistics.",
  );
});
