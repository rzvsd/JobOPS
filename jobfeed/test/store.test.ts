import assert from "node:assert/strict";
import { test } from "node:test";
import { DEFAULT_PERSONA, Store } from "../src/store.ts";
import type { JobInput } from "../src/types.ts";

const NOW = new Date("2026-12-16T12:00:00Z");
const daysAgo = (n: number) =>
  new Date(NOW.getTime() - n * 86_400_000).toISOString();

function job(id: string, p: Partial<JobInput> = {}): JobInput {
  return {
    source: "t",
    sourceId: id,
    title: `AI Engineer ${id}`,
    company: "Acme",
    location: "Bucharest, Romania",
    remote: false,
    url: `https://x/${id}`,
    description: "",
    postedAt: daysAgo(1),
    ...p,
  };
}

test("persona 1 is prefilled on first start, once", () => {
  const s = new Store(":memory:");
  s.ensureDefaultPersona();
  s.ensureDefaultPersona();
  const ps = s.listPersonas();
  assert.equal(ps.length, 1);
  assert.equal(ps[0]?.name, "Razvan");
  assert.deepEqual(ps[0]?.keywords, DEFAULT_PERSONA.keywords);
});

test("same job from two sources is stored once", () => {
  const s = new Store(":memory:");
  assert.equal(s.upsertJob(job("1", { company: "Acme Inc." })), "added");
  assert.equal(
    s.upsertJob({ ...job("1", { company: "ACME" }), source: "other" }),
    "seen",
  );
  assert.equal(s.upsertJob(job("1")), "seen");
  assert.equal(s.countJobs(), 1);
});

test("editing a persona re-applies it to stored jobs and deletes nothing (A-03)", () => {
  const s = new Store(":memory:");
  s.upsertJob(job("1", { title: "AI Engineer" }));
  s.upsertJob(job("2", { title: "Freight Forwarding Specialist" }));
  const p = s.createPersona({
    name: "P",
    keywords: ["AI"],
    excludes: [],
    places: ["Romania"],
    remote: false,
  });
  assert.deepEqual(
    s.listJobs({ personaId: p.id }).jobs.map((j) => j.sourceId),
    ["1"],
  );
  s.updatePersona(p.id, { ...p, keywords: ["freight forwarding"] });
  assert.deepEqual(
    s.listJobs({ personaId: p.id }).jobs.map((j) => j.sourceId),
    ["2"],
  );
  assert.equal(s.countJobs(), 2);
});

test("save, hide and applied are kept per persona", () => {
  const s = new Store(":memory:");
  s.upsertJob(job("1"));
  const a = s.createPersona({
    name: "A",
    keywords: ["AI"],
    excludes: [],
    places: ["Romania"],
    remote: false,
  });
  const b = s.createPersona({
    name: "B",
    keywords: ["AI"],
    excludes: [],
    places: ["Romania"],
    remote: false,
  });
  s.setState(a.id, "t:1", { hidden: true });
  s.setState(b.id, "t:1", { saved: true });
  assert.equal(s.listJobs({ personaId: a.id }).total, 0);
  assert.equal(s.listJobs({ personaId: a.id, view: "hidden" }).total, 1);
  assert.equal(s.listJobs({ personaId: b.id }).total, 1);
  assert.equal(s.listJobs({ personaId: b.id, view: "saved" }).total, 1);
  assert.equal(s.listJobs({ personaId: a.id, view: "saved" }).total, 0);
});

test("filters: text, keyword, place, source, age, since", () => {
  const s = new Store(":memory:");
  s.upsertJob(
    job("1", { title: "AI Engineer", postedAt: daysAgo(1) }),
    new Date("2026-12-16T10:00:00Z"),
  );
  s.upsertJob(
    job("2", {
      title: "SAP Consultant",
      source: "u",
      location: "Cluj, Romania",
      postedAt: daysAgo(10),
    }),
    new Date("2026-12-16T11:00:00Z"),
  );
  const p = s.createPersona({
    name: "P",
    keywords: ["AI", "SAP"],
    excludes: [],
    places: ["Romania"],
    remote: false,
  });
  const ids = (q: object) =>
    s.listJobs({ personaId: p.id, now: NOW, ...q }).jobs.map((j) => j.sourceId);
  assert.deepEqual(ids({ q: "consultant" }), ["2"]);
  assert.deepEqual(ids({ keyword: "AI" }), ["1"]);
  assert.deepEqual(ids({ place: "cluj" }), ["2"]);
  assert.deepEqual(ids({ source: "t" }), ["1"]);
  assert.deepEqual(ids({ days: 3 }), ["1"]);
  assert.deepEqual(ids({ since: "2026-12-16T10:30:00.000Z" }), ["2"]);
  assert.deepEqual(s.facets(p.id).keywords, { AI: 1, SAP: 1 });
});

test("prune removes jobs older than 45 days unless saved or applied (A-06)", () => {
  const s = new Store(":memory:");
  s.upsertJob(job("old", { postedAt: daysAgo(50) }));
  s.upsertJob(job("saved", { postedAt: daysAgo(50) }));
  s.upsertJob(job("applied", { postedAt: daysAgo(60) }));
  s.upsertJob(job("fresh", { postedAt: daysAgo(44) }));
  const p = s.createPersona({
    name: "P",
    keywords: ["AI"],
    excludes: [],
    places: ["Romania"],
    remote: false,
  });
  s.setState(p.id, "t:saved", { saved: true });
  s.setState(p.id, "t:applied", { applied: true });
  assert.equal(s.prune(NOW), 1);
  assert.equal(s.getJob("t:old"), null);
  assert.ok(s.getJob("t:saved"));
  assert.ok(s.getJob("t:applied"));
  assert.ok(s.getJob("t:fresh"));
});

test("settings: defaults, then saved values", () => {
  const s = new Store(":memory:");
  assert.equal(s.getSettings().adzunaAppKey, "");
  s.saveSettings({ adzunaAppId: "id1", adzunaAppKey: "k1" });
  assert.equal(s.getSettings().adzunaAppKey, "k1");
  assert.ok(s.getSettings().greenhouseBoards.length > 0);
});

test("saved and applied jobs stay reachable after a persona edit stops matching them", () => {
  const s = new Store(":memory:");
  s.upsertJob(job("1", { title: "AI Engineer" }));
  const p = s.createPersona({
    name: "P",
    keywords: ["AI"],
    excludes: [],
    places: ["Romania"],
    remote: false,
  });
  s.setState(p.id, "t:1", { saved: true, applied: true });
  s.updatePersona(p.id, { ...p, keywords: ["SAP"] });
  assert.equal(s.listJobs({ personaId: p.id }).total, 0);
  const saved = s.listJobs({ personaId: p.id, view: "saved" });
  assert.equal(saved.total, 1);
  assert.deepEqual(saved.jobs[0]?.matched, []);
  assert.equal(s.listJobs({ personaId: p.id, view: "applied" }).total, 1);
});
