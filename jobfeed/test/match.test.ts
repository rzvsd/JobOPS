import assert from "node:assert/strict";
import { test } from "node:test";
import { compilePersona, matchJob } from "../src/match.ts";
import type { JobInput, Persona } from "../src/types.ts";

const persona: Persona = {
  id: 1,
  name: "Razvan",
  keywords: ["AI", "logistics", "freight forwarding", "SAP"],
  excludes: ["driver", "intern"],
  places: ["Romania", "EU", "UK", "US", "UAE", "remote EMEA"],
  remote: true,
  updatedAt: "",
};
const cp = compilePersona(persona);

function job(p: Partial<JobInput>): JobInput {
  return {
    source: "t",
    sourceId: "1",
    title: "Engineer",
    company: "Acme",
    location: "Berlin, Germany",
    remote: false,
    url: "https://x",
    description: "",
    postedAt: "2026-12-16T00:00:00Z",
    ...p,
  };
}

test("keyword in title matches, whole word only", () => {
  assert.deepEqual(matchJob(job({ title: "AI Engineer" }), cp), ["AI"]);
  assert.equal(
    matchJob(
      job({ title: "Sales Manager", description: "said the main thing" }),
      cp,
    ),
    null,
  );
});

test("keyword in description matches; phrases and accents", () => {
  assert.deepEqual(
    matchJob(
      job({ description: "We do Freight Forwarding across Europe." }),
      cp,
    ),
    ["freight forwarding"],
  );
  assert.deepEqual(
    matchJob(
      job({ title: "Consultant SAP", location: "Timișoara, România" }),
      cp,
    ),
    ["SAP"],
  );
});

test("exclude word in title drops the job; in description it does not", () => {
  assert.equal(matchJob(job({ title: "Logistics Driver" }), cp), null);
  assert.equal(matchJob(job({ title: "Logistics Intern" }), cp), null);
  assert.deepEqual(
    matchJob(
      job({
        title: "Logistics Planner",
        description: "You are a key driver of growth",
      }),
      cp,
    ),
    ["logistics"],
  );
});

test("place must match for on-site jobs", () => {
  assert.ok(matchJob(job({ title: "AI Lead", location: "Dubai" }), cp));
  assert.ok(
    matchJob(job({ title: "AI Lead", location: "San Francisco, CA" }), cp),
  );
  assert.ok(
    matchJob(job({ title: "AI Lead", location: "London, England" }), cp),
  );
  assert.ok(
    matchJob(
      job({ title: "AI Lead", location: "Remote", countryHint: "Spain" }),
      cp,
    ),
  );
  assert.equal(
    matchJob(job({ title: "AI Lead", location: "Bangalore, India" }), cp),
    null,
  );
  assert.equal(
    matchJob(job({ title: "AI Lead", location: "Toronto, Canada" }), cp),
    null,
  );
  // "remote EMEA" does not let on-site jobs elsewhere in EMEA in.
  assert.equal(
    matchJob(job({ title: "AI Lead", location: "Cairo, Egypt" }), cp),
    null,
  );
});

test("remote jobs: accepted unless limited to a place outside the persona", () => {
  assert.ok(
    matchJob(job({ title: "AI Lead", location: "Remote", remote: true }), cp),
  );
  assert.ok(
    matchJob(
      job({
        title: "AI Lead",
        location: "Anywhere in the world",
        remote: true,
      }),
      cp,
    ),
  );
  assert.ok(matchJob(job({ title: "AI Lead", location: "Remote - EMEA" }), cp));
  assert.ok(
    matchJob(job({ title: "AI Lead", location: "Remote (Europe)" }), cp),
  );
  assert.ok(
    matchJob(
      job({ title: "AI Lead", location: "Remote, Egypt", remote: true }),
      cp,
    ),
  );
  assert.equal(
    matchJob(
      job({ title: "AI Lead", location: "Remote - India", remote: true }),
      cp,
    ),
    null,
  );
  assert.equal(
    matchJob(
      job({ title: "AI Lead", location: "Remote, Canada", remote: true }),
      cp,
    ),
    null,
  );
});

test("persona that does not accept remote", () => {
  const onsite = compilePersona({
    ...persona,
    places: ["Romania"],
    remote: false,
  });
  assert.equal(
    matchJob(
      job({ title: "AI Lead", location: "Remote", remote: true }),
      onsite,
    ),
    null,
  );
  assert.ok(
    matchJob(job({ title: "AI Lead", location: "Cluj-Napoca" }), onsite),
  );
});

test("free-text place matches itself", () => {
  const p = compilePersona({
    ...persona,
    places: ["Rotterdam port"],
    remote: false,
  });
  assert.ok(
    matchJob(job({ title: "Logistics", location: "Rotterdam Port, NL" }), p),
  );
});
