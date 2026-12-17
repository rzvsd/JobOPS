import assert from "node:assert/strict";
import type { AddressInfo } from "node:net";
import { after, before, test } from "node:test";
import { createApp, startScheduler } from "../src/server.ts";
import { Store } from "../src/store.ts";

const store = new Store(":memory:");
store.ensureDefaultPersona();
store.upsertJob({
  source: "t",
  sourceId: "1",
  title: "AI Engineer",
  company: "Acme",
  location: "Bucharest",
  remote: false,
  url: "https://example.com/1",
  description: "d",
  postedAt: new Date().toISOString(),
});
store.rematch();
const app = createApp(store, { collect: { sources: [] } });
let base = "";

before(async () => {
  await new Promise<void>((r) => app.listen(0, "127.0.0.1", r));
  base = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});
after(() => app.close());

const call = async (path: string, init?: RequestInit) => {
  const res = await fetch(base + path, {
    ...init,
    headers: { "Content-Type": "application/json" },
  });
  const json = await res.json();
  assert.ok(res.headers.get("x-request-id"));
  return { status: res.status, body: json.ok ? json.data : json, json };
};

test("page and health", async () => {
  const res = await fetch(`${base}/`);
  assert.equal(res.status, 200);
  assert.match(await res.text(), /<title>Job Feed<\/title>/);
  assert.equal((await call("/healthz")).body.ok, true);
  const err = await call("/api/nope");
  assert.equal(err.json.ok, false);
  assert.equal(err.json.error.code, "NOT_FOUND");
  const echoed = await fetch(`${base}/api/status`, {
    headers: { "x-request-id": "abc-1" },
  });
  assert.equal(echoed.headers.get("x-request-id"), "abc-1");
  assert.equal((await echoed.json()).meta.requestId, "abc-1");
  assert.equal((await fetch(`${base}/../src/server.ts`)).status, 404);
});

test("persona 1 lists its matched job; state is per persona", async () => {
  const jobs = await call("/api/jobs?persona=1");
  assert.equal(jobs.body.total, 1);
  assert.equal(jobs.body.jobs[0].url, "https://example.com/1");
  const p2 = await call("/api/personas", {
    method: "POST",
    body: JSON.stringify({
      name: "Andreea",
      keywords: "AI, SAP",
      places: "Romania",
      remote: false,
    }),
  });
  assert.equal(p2.status, 201);
  await call("/api/jobs/state", {
    method: "POST",
    body: JSON.stringify({ personaId: 1, jobId: "t:1", hidden: true }),
  });
  assert.equal((await call("/api/jobs?persona=1")).body.total, 0);
  assert.equal((await call("/api/jobs?persona=1&view=hidden")).body.total, 1);
  assert.equal((await call(`/api/jobs?persona=${p2.body.id}`)).body.total, 1);
});

test("persona edit re-filters at once; bad input is refused", async () => {
  const put = await call("/api/personas/1", {
    method: "PUT",
    body: JSON.stringify({
      name: "Razvan",
      keywords: ["forklift"],
      places: ["Romania"],
      remote: true,
    }),
  });
  assert.equal(put.status, 200);
  // The hidden mark survives the edit (marks are kept even when a job stops matching).
  assert.equal((await call("/api/jobs?persona=1&view=hidden")).body.total, 1);
  assert.equal((await call("/api/jobs?persona=1")).body.total, 0);
  assert.equal(
    (
      await call("/api/personas/1", {
        method: "PUT",
        body: JSON.stringify({ name: "", keywords: [] }),
      })
    ).status,
    400,
  );
  assert.equal((await call("/api/jobs?persona=99")).status, 404);
});

test("settings: Adzuna key is stored but never sent back", async () => {
  const put = await call("/api/settings", {
    method: "PUT",
    body: JSON.stringify({
      adzunaAppId: "abc",
      adzunaAppKey: "secret",
      greenhouseBoards: "Anthropic, flexport",
    }),
  });
  assert.equal(put.body.adzunaKeySet, true);
  assert.equal(put.body.adzunaAppKey, "");
  assert.deepEqual(put.body.greenhouseBoards, ["anthropic", "flexport"]);
  assert.equal(store.getSettings().adzunaAppKey, "secret");
  await call("/api/settings", {
    method: "PUT",
    body: JSON.stringify({ adzunaAppKey: "" }),
  });
  assert.equal(store.getSettings().adzunaAppKey, "secret");
});

test("run now and status", async () => {
  const run = await call("/api/run", { method: "POST" });
  assert.equal(run.status, 202);
  const status = await call("/api/status");
  assert.equal(typeof status.body.jobs, "number");
});

test("scheduler runs at boot and then on every interval (A-06)", async () => {
  let runs = 0;
  const s = startScheduler(async () => void runs++, {
    everyMs: 40,
    firstDelayMs: 5,
  });
  await new Promise((r) => setTimeout(r, 110));
  s.stop();
  assert.ok(runs >= 3, `ran ${runs} times`);
});

test("settings: SerpApi key hidden, at most 8 Google searches", async () => {
  const put = await call("/api/settings", {
    method: "PUT",
    body: JSON.stringify({
      serpapiKey: "sk",
      googleJobsSearches: "AI @ Romania\n\nlogistics @ Spain",
    }),
  });
  assert.equal(put.body.serpapiKeySet, true);
  assert.equal(put.body.serpapiKey, "");
  assert.deepEqual(put.body.googleJobsSearches, [
    "AI @ Romania",
    "logistics @ Spain",
  ]);
  const tooMany = await call("/api/settings", {
    method: "PUT",
    body: JSON.stringify({
      googleJobsSearches: Array(9).fill("AI @ X").join("\n"),
    }),
  });
  assert.equal(tooMany.status, 400);
});
