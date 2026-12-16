import assert from "node:assert/strict";
import { test } from "node:test";
import { runCollect, safeError } from "../src/collect.ts";
import { adzuna, arbeitnow, greenhouse } from "../src/sources/apis.ts";
import type { Source, SourceContext } from "../src/sources/common.ts";
import { ejobs } from "../src/sources/romania.ts";
import { Store } from "../src/store.ts";
import * as S from "./fixtures/samples.ts";

const NOW = new Date("2026-12-16T12:00:00Z");

function fakeFetch(
  routes: Record<string, unknown>,
  calls: string[] = [],
): SourceContext["fetchText"] {
  return async (url) => {
    calls.push(url);
    for (const [prefix, body] of Object.entries(routes)) {
      if (url.startsWith(prefix))
        return {
          status: 200,
          text: typeof body === "string" ? body : JSON.stringify(body),
        };
    }
    return { status: 404, text: "" };
  };
}

function store(): Store {
  const s = new Store(":memory:");
  s.createPersona({
    name: "R",
    keywords: ["AI", "logistics", "SAP"],
    excludes: [],
    places: ["Romania", "EU", "UK"],
    remote: true,
  });
  return s;
}

test("collect stores only jobs posted in the last 14 days and matches them", async () => {
  const s = store();
  const res = await runCollect(s, {
    sources: [arbeitnow],
    now: NOW,
    fetchText: fakeFetch({ "https://www.arbeitnow.com/": S.ARBEITNOW }),
  });
  assert.equal(res[0]?.fetched, 2);
  assert.equal(res[0]?.added, 1);
  assert.equal(s.countJobs(), 1);
  assert.equal(s.listJobs({ personaId: 1 }).total, 1);
});

test("the same job from two sources is stored once", async () => {
  const s = store();
  const twin: Source = {
    name: "twin",
    minIntervalHours: 0,
    enabled: () => true,
    fetch: async () => [
      {
        source: "twin",
        sourceId: "z",
        title: "AI Specialist",
        company: "ACME gmbh",
        location: "Erfurt, Germany",
        remote: false,
        url: "https://twin/z",
        description: "",
        postedAt: NOW.toISOString(),
      },
    ],
  };
  await runCollect(s, {
    sources: [arbeitnow, twin],
    now: NOW,
    fetchText: fakeFetch({ "https://www.arbeitnow.com/": S.ARBEITNOW }),
  });
  assert.equal(s.countJobs(), 1);
});

test("Adzuna stays off without a key and runs once the key is saved (A-07)", async () => {
  const s = store();
  const calls: string[] = [];
  const fetchText = fakeFetch({ "https://api.adzuna.com/": S.ADZUNA }, calls);
  let res = await runCollect(s, { sources: [adzuna], now: NOW, fetchText });
  assert.equal(res[0]?.skipped, "off");
  assert.equal(calls.length, 0);
  s.saveSettings({ adzunaAppId: "id", adzunaAppKey: "key" });
  res = await runCollect(s, { sources: [adzuna], now: NOW, fetchText });
  assert.equal(res[0]?.error, undefined);
  assert.ok(
    calls.some(
      (u) =>
        u.includes("app_key=key") && u.includes("what_or=ai+logistics+sap"),
    ),
  );
  assert.equal(s.countJobs(), 1);
});

test("a source is not called again before its interval unless forced", async () => {
  const s = store();
  const calls: string[] = [];
  const fetchText = fakeFetch(
    { "https://www.arbeitnow.com/": S.ARBEITNOW },
    calls,
  );
  await runCollect(s, { sources: [arbeitnow], now: NOW, fetchText });
  const res = await runCollect(s, {
    sources: [arbeitnow],
    now: new Date(NOW.getTime() + 3_600_000),
    fetchText,
  });
  assert.equal(res[0]?.skipped, "ran recently");
  await runCollect(s, {
    sources: [arbeitnow],
    now: new Date(NOW.getTime() + 3_600_000),
    fetchText,
    force: true,
  });
  assert.equal(calls.length, 2);
});

test("a failing board is reported but does not stop the others", async () => {
  const s = store();
  s.saveSettings({ greenhouseBoards: ["anthropic", "nope"] });
  const res = await runCollect(s, {
    sources: [greenhouse],
    now: NOW,
    fetchText: fakeFetch({
      "https://boards-api.greenhouse.io/v1/boards/anthropic/": S.GREENHOUSE,
    }),
  });
  assert.equal(res[0]?.added, 1);
  assert.match(res[0]?.error ?? "", /nope/);
  assert.equal(s.lastRuns()[0]?.added, 1);
});

test("eJobs: new jobs get their description from the job page", async () => {
  const s = store();
  await runCollect(s, {
    sources: [ejobs],
    now: NOW,
    fetchText: fakeFetch({
      "https://www.ejobs.ro/api/cities": S.EJOBS_CITIES,
      "https://www.ejobs.ro/locuri-de-munca/": S.EJOBS_LIST,
      "https://www.ejobs.ro/user/": S.EJOBS_DETAIL,
    }),
  });
  const job = s.getJob("ejobs:77");
  assert.equal(job?.description, "Coordonare transport, SAP.");
  assert.equal(s.listJobs({ personaId: 1 }).total, 1);
});

test("a stored job without a description gets it on a later run", async () => {
  const s = store();
  let pages = 0;
  const routes = {
    "https://www.ejobs.ro/api/cities": S.EJOBS_CITIES,
    "https://www.ejobs.ro/locuri-de-munca/": S.EJOBS_LIST,
  };
  const fetchText: SourceContext["fetchText"] = async (url) => {
    if (url.startsWith("https://www.ejobs.ro/user/")) {
      pages++;
      return pages <= 3
        ? { status: 500, text: "" }
        : { status: 200, text: S.EJOBS_DETAIL };
    }
    return fakeFetch(routes)(url);
  };
  await runCollect(s, { sources: [ejobs], now: NOW, fetchText });
  assert.equal(s.getJob("ejobs:77")?.description, "");
  await runCollect(s, {
    sources: [ejobs],
    now: new Date(NOW.getTime() + 3 * 3_600_000),
    fetchText,
  });
  assert.equal(s.getJob("ejobs:77")?.description, "Coordonare transport, SAP.");
  assert.equal(s.getJob("ejobs:77")?.remote, true);
});

test("upstream problems are stored without body fragments or keys", async () => {
  const s = store();
  const res = await runCollect(s, {
    sources: [arbeitnow],
    now: NOW,
    fetchText: async () => ({ status: 200, text: "<html>secret body" }),
  });
  assert.equal(res[0]?.error, "the source sent data that is not valid JSON");
  assert.equal(
    safeError(new Error("HTTP 500 app_key=abc123&x=1")),
    "HTTP 500 app_key=***&x=1",
  );
});
