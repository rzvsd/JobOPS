// Seeds a sample database, starts the feed and saves screenshots of every view.
// Usage: node jobfeed/scripts/screenshot.mjs [outDir]   (default harness/evidence/T-04)
import { spawn } from "node:child_process";
import { mkdirSync, mkdtempSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { fileURLToPath } from "node:url";
import { Store } from "../src/store.ts";

const require = createRequire(import.meta.url);
const { chromium } = require("playwright");
const root = resolve(fileURLToPath(new URL("..", import.meta.url)));
const out = resolve(
  process.argv[2] ?? join(root, "..", "harness", "evidence", "T-04"),
);
mkdirSync(out, { recursive: true });

const data = mkdtempSync(join(tmpdir(), "jobfeed-shot-"));
const store = new Store(join(data, "jobfeed.db"));
store.ensureDefaultPersona();
const now = Date.now();
const iso = (h) => new Date(now - h * 3_600_000).toISOString();
const sample = [
  [
    "greenhouse",
    "Applied AI Engineer, EMEA",
    "Anthropic",
    "London, UK",
    false,
    3,
    0.2,
    "Work with enterprise customers to deploy AI systems.\n\n• Python and cloud experience\n• Customer-facing projects across EMEA",
  ],
  [
    "ejobs",
    "Specialist Logistică / Freight Forwarding",
    "Gamma Logistics SRL",
    "Timișoara",
    false,
    20,
    0.5,
    "Coordonare transport rutier și maritim, relația cu clienții, SAP.",
  ],
  [
    "arbeitnow",
    "SAP EWM Consultant (m/w/d)",
    "Acme GmbH",
    "Hamburg",
    false,
    30,
    5,
    "SAP EWM rollout for logistics hubs.",
  ],
  [
    "adzuna",
    "Supply Chain Analyst",
    "Beta Ltd",
    "Manchester, Greater Manchester",
    false,
    48,
    5,
    "Supply chain analytics with Oracle and Power BI.",
  ],
  [
    "ashby",
    "Solutions Engineer, AI",
    "openai",
    "Dubai | Abu Dhabi",
    false,
    60,
    6,
    "AI deployments in the Gulf region.",
  ],
  [
    "remotive",
    "ML Platform Engineer",
    "Remote Co",
    "Remote - Europe",
    true,
    80,
    30,
    "Cloud ML platform, Kubernetes, AI tooling.",
  ],
  [
    "lever",
    "Logistics Data Engineer",
    "Flexport",
    "Bucharest | Cluj",
    false,
    120,
    50,
    "Freight forwarding data pipelines.",
  ],
];
for (const [
  source,
  title,
  company,
  location,
  remote,
  postedH,
  seenH,
  description,
] of sample) {
  store.upsertJob(
    {
      source,
      sourceId: title,
      title,
      company,
      location,
      remote,
      url: `https://example.com/${encodeURIComponent(title)}`,
      description,
      postedAt: iso(postedH),
      countryHint:
        source === "arbeitnow"
          ? "Germany"
          : source === "ejobs"
            ? "Romania"
            : undefined,
    },
    new Date(now - seenH * 3_600_000),
  );
}
store.rematch();
store.setState(1, "lever:Logistics Data Engineer", { applied: true });
store.setState(1, "remotive:ML Platform Engineer", { saved: true });
const r = store.startRun("arbeitnow");
store.finishRun(r, 512, 3, null);
const g = store.startRun("greenhouse");
store.finishRun(g, 830, 12, "partly failed: nope: not found (404)");
store.close();

const port = 3900 + Math.floor(Math.random() * 90);
const server = spawn(
  process.execPath,
  ["--disable-warning=ExperimentalWarning", join(root, "src/server.ts")],
  {
    env: {
      ...process.env,
      DATA_DIR: data,
      PORT: String(port),
      JOBFEED_NO_SCHEDULER: "1",
    },
    stdio: "inherit",
  },
);
const base = `http://127.0.0.1:${port}`;
for (let i = 0; i < 50; i++) {
  try {
    if ((await fetch(`${base}/healthz`)).ok) break;
  } catch {}
  await new Promise((r) => setTimeout(r, 100));
}

const browser = await chromium.launch();
let failed = false;
try {
  const ctx = await browser.newContext({
    viewport: { width: 1200, height: 900 },
    deviceScaleFactor: 1,
  });
  await ctx.addInitScript(
    (t) => localStorage.setItem("jf.lastVisit.1", t),
    iso(1),
  );
  const page = await ctx.newPage();
  page.on("pageerror", (e) => {
    failed = true;
    console.error("page error:", e.message);
  });
  await page.goto(base);
  await page.waitForSelector(".job");
  const count = await page.locator(".job").count();
  const newCount = await page.locator(".badge.new:not([hidden])").count();
  console.log(`feed: ${count} jobs, ${newCount} new`);
  if (count < 5 || newCount !== 2) failed = true;
  await page.locator(".job-title").first().click();
  await page.screenshot({ path: join(out, "feed.png"), fullPage: true });
  await page.click('[data-show="saved"]');
  await page.waitForTimeout(300);
  if ((await page.locator(".job").count()) !== 1) failed = true;
  await page.click('[data-view="personas"]');
  await page.waitForSelector("#persona-form textarea");
  await page.screenshot({ path: join(out, "personas.png"), fullPage: true });
  await page.click('[data-view="settings"]');
  await page.waitForSelector("#runs tr");
  await page.screenshot({ path: join(out, "settings.png"), fullPage: true });
  const phone = await browser.newContext({
    viewport: { width: 390, height: 844 },
    deviceScaleFactor: 1,
  });
  const p2 = await phone.newPage();
  await p2.goto(base);
  await p2.waitForSelector(".job");
  await p2.screenshot({ path: join(out, "feed-phone.png") });
  console.log(`screenshots saved to ${out}`);
} finally {
  await browser.close();
  server.kill();
}
process.exit(failed ? 1 : 0);
