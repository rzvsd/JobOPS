import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import type { Browser } from "playwright";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { AttemptInput, AttemptResult } from "./attempt";

vi.mock("../profile", () => ({
  getProfile: vi.fn(async () => ({
    basics: { name: "Ana Pop", email: "ana@example.com" },
  })),
}));

const fakeBrowser = { close: async () => undefined } as unknown as Browser;
const submitted: AttemptResult = {
  outcome: "submitted",
  reasonCode: null,
  reason: null,
  answers: [],
  hasScreenshot: false,
};

describe.sequential("auto-apply service", () => {
  let tempDir: string;
  let jobsRepo: typeof import("@server/repositories/jobs");
  let settingsRepo: typeof import("@server/repositories/settings");
  let autoApply: typeof import("./index");
  let pdf: typeof import("../pdf");

  beforeEach(async () => {
    vi.resetModules();
    tempDir = await mkdtemp(join(tmpdir(), "job-ops-auto-apply-"));
    process.env.DATA_DIR = tempDir;
    process.env.NODE_ENV = "test";
    await import("@server/db/migrate");
    jobsRepo = await import("@server/repositories/jobs");
    settingsRepo = await import("@server/repositories/settings");
    pdf = await import("../pdf");
    autoApply = await import("./index");
    await settingsRepo.setSetting("autoApplyEnabled", "1");
  });

  afterEach(async () => {
    const { closeDb } = await import("@server/db/index");
    closeDb();
    await rm(tempDir, { recursive: true, force: true });
  });

  async function readyJob(
    id: number,
    score: number,
    url = `https://job-boards.greenhouse.io/acme/jobs/${1000 + id}`,
    extra: Record<string, unknown> = {},
  ) {
    const job = await jobsRepo.createJob({
      source: "manual",
      title: `Role ${id}`,
      employer: "Acme",
      jobUrl: url,
      jobDescription: "Plan shipments.",
      ...extra,
    });
    const path = pdf.getPdfPath(job.id);
    await mkdir(dirname(path), { recursive: true });
    await writeFile(path, "%PDF-1.4");
    await jobsRepo.updateJob(job.id, {
      status: "ready",
      suitabilityScore: score,
      pdfPath: path,
    });
    return job;
  }

  const deps = (attempt: (input: AttemptInput) => Promise<AttemptResult>) => ({
    launchBrowser: async () => fakeBrowser,
    attempt,
  });

  it("does nothing while switched off", async () => {
    await settingsRepo.setSetting("autoApplyEnabled", "0");
    await readyJob(1, 90);
    const attempt = vi.fn(async () => submitted);
    const summary = await autoApply.runAutoApply(deps(attempt));
    expect(summary.stoppedBy).toBe("disabled");
    expect(attempt).not.toHaveBeenCalled();
  });

  it("applies best first, stops at the daily cap and marks jobs applied", async () => {
    await settingsRepo.setSetting("autoApplyDailyCap", "2");
    const low = await readyJob(1, 75);
    const top = await readyJob(2, 95);
    const mid = await readyJob(3, 85);
    await readyJob(4, 40); // below the minimum score
    const order: string[] = [];
    const summary = await autoApply.runAutoApply(
      deps(async (input) => {
        order.push(input.job.id);
        return submitted;
      }),
    );
    expect(order).toEqual([top.id, mid.id]);
    expect(summary).toMatchObject({ submitted: 2, stoppedBy: "cap" });
    expect((await jobsRepo.getJobById(top.id))?.status).toBe("applied");
    expect((await jobsRepo.getJobById(low.id))?.status).toBe("ready");

    // The cap holds for the rest of the day.
    const again = await autoApply.runAutoApply(deps(async () => submitted));
    expect(again).toMatchObject({ attempted: 0, stoppedBy: "cap" });

    const overview = await autoApply.getAutoApplyOverview();
    expect(overview.submittedToday).toBe(2);
    expect(overview.appliedByBot.map((item) => item.jobId).sort()).toEqual(
      [top.id, mid.id].sort(),
    );
    expect(overview.needsYou.map((item) => item.jobId)).toContain(low.id);
  });

  it("lists unsupported sites for the user without opening a browser", async () => {
    const linkedin = await readyJob(
      1,
      90,
      "https://www.linkedin.com/jobs/view/1",
    );
    const launchBrowser = vi.fn(async () => fakeBrowser);
    const summary = await autoApply.runAutoApply({
      launchBrowser,
      attempt: async () => submitted,
    });
    expect(launchBrowser).not.toHaveBeenCalled();
    expect(summary).toMatchObject({ submitted: 0, needsManual: 1 });
    const overview = await autoApply.getAutoApplyOverview();
    expect(overview.needsYou[0]).toMatchObject({ jobId: linkedin.id });
    expect(overview.needsYou[0].record?.reason).toContain("LinkedIn");
  });

  it("follows a board listing to the company form and applies there", async () => {
    const lever =
      "https://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666";
    const listed = await readyJob(1, 90, "https://board.example/job/1");
    const deadEnd = await readyJob(2, 80, "https://board.example/job/2", {
      title: "Other role",
    });
    const fetchPage = vi.fn(async (url: string) =>
      url.endsWith("/1") ? `<a href="${lever}">Apply</a>` : "<p>No link</p>",
    );
    const attempt = vi.fn(async (_input: AttemptInput) => submitted);
    const summary = await autoApply.runAutoApply({
      ...deps(attempt),
      fetchPage,
    });
    expect(summary).toMatchObject({ submitted: 1, needsManual: 1 });
    expect(attempt).toHaveBeenCalledTimes(1);
    expect(attempt.mock.calls[0][0].target).toEqual({
      kind: "lever",
      applyUrl: `${lever}/apply`,
    });
    expect((await jobsRepo.getJobById(listed.id))?.applicationLink).toBe(
      `${lever}/apply`,
    );
    const overview = await autoApply.getAutoApplyOverview();
    expect(
      overview.needsYou.find((item) => item.jobId === deadEnd.id)?.record
        ?.reasonCode,
    ).toBe("unsupported_site");
  });

  it("tries each job once and never the same role twice", async () => {
    const first = await readyJob(1, 90);
    const duplicate = await readyJob(
      2,
      80,
      "https://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666",
      { title: "Role 1" },
    );
    const failing = await readyJob(3, 70);
    const attempt = vi.fn(
      async (input: AttemptInput): Promise<AttemptResult> =>
        input.job.id === failing.id
          ? {
              outcome: "needs_manual",
              reasonCode: "captcha",
              reason: "CAPTCHA",
              answers: [],
              hasScreenshot: false,
            }
          : submitted,
    );
    await autoApply.runAutoApply(deps(attempt));
    expect(attempt.mock.calls.map(([input]) => input.job.id)).toEqual([
      first.id,
      failing.id,
    ]);
    const overview = await autoApply.getAutoApplyOverview();
    const reasons = Object.fromEntries(
      overview.needsYou.map((item) => [item.jobId, item.record?.reason]),
    );
    expect(reasons[duplicate.id]).toContain("already applied");
    expect(reasons[failing.id]).toBe("CAPTCHA");

    attempt.mockClear();
    await autoApply.runAutoApply(deps(attempt));
    expect(attempt).not.toHaveBeenCalled();
  });

  it("treats an unconfirmed submit as taken for that role", async () => {
    const first = await readyJob(1, 90);
    await readyJob(
      2,
      80,
      "https://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666",
      { title: "Role 1" },
    );
    const attempt = vi.fn(
      async (_input: AttemptInput): Promise<AttemptResult> => ({
        ...submitted,
        outcome: "unconfirmed",
        reasonCode: "no_confirmation",
        reason: "No confirmation",
      }),
    );
    await autoApply.runAutoApply(deps(attempt));
    expect(attempt.mock.calls.map(([input]) => input.job.id)).toEqual([
      first.id,
    ]);
    expect((await jobsRepo.getJobById(first.id))?.status).toBe("ready");
    attempt.mockClear();
    await autoApply.runAutoApply(deps(attempt));
    expect(attempt).not.toHaveBeenCalled();
  });

  it("keeps records, settings and the busy lock apart between workspaces", async () => {
    const { db, schema } = await import("@server/db/index");
    const { runWithRequestContext } = await import("@infra/request-context");
    await db
      .insert(schema.tenants)
      .values({ id: "tenant_b", name: "B", slug: "b" });
    const inB = <T>(fn: () => Promise<T>) =>
      runWithRequestContext({ requestId: "t", tenantId: "tenant_b" }, fn);

    const jobA = await readyJob(1, 90);
    // Workspace B has auto-apply off and no jobs of its own.
    expect(
      (await inB(() => autoApply.runAutoApply(deps(async () => submitted))))
        .stoppedBy,
    ).toBe("disabled");

    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    const runA = autoApply.runAutoApply(
      deps(async () => {
        await gate;
        return submitted;
      }),
    );
    await vi.waitFor(async () =>
      expect((await autoApply.getAutoApplyOverview()).running).toBe(true),
    );
    // A's run in progress does not block or show up in B.
    await inB(() => settingsRepo.setSetting("autoApplyEnabled", "1"));
    const overviewB = await inB(() => autoApply.getAutoApplyOverview());
    expect(overviewB.running).toBe(false);
    expect(
      (await inB(() => autoApply.runAutoApply(deps(async () => submitted))))
        .stoppedBy,
    ).toBe("no_more_jobs");
    release();
    expect((await runA).submitted).toBe(1);

    const afterB = await inB(() => autoApply.getAutoApplyOverview());
    expect(afterB.appliedByBot).toHaveLength(0);
    expect(afterB.needsYou).toHaveLength(0);
    expect(afterB.submittedToday).toBe(0);
    expect((await autoApply.getAutoApplyOverview()).appliedByBot[0].jobId).toBe(
      jobA.id,
    );
    expect(
      await inB(async () => autoApply.getAutoApplyScreenshotPath(jobA.id)),
    ).not.toBe(autoApply.getAutoApplyScreenshotPath(jobA.id));
    await expect(inB(() => autoApply.testAutoApply(jobA.id))).rejects.toThrow(
      /not found/i,
    );
  });

  it("a test run never marks the job applied and can be followed by a real one", async () => {
    const job = await readyJob(1, 90);
    const record = await autoApply.testAutoApply(
      job.id,
      deps(async (input) => {
        expect(input.dryRun).toBe(true);
        return { ...submitted, outcome: "dry_run" };
      }),
    );
    expect(record.outcome).toBe("dry_run");
    expect((await jobsRepo.getJobById(job.id))?.status).toBe("ready");
    const summary = await autoApply.runAutoApply(deps(async () => submitted));
    expect(summary.submitted).toBe(1);
  });
});
