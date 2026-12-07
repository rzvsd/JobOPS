import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const callJson = vi.fn();

vi.mock("./modelSelection", () => ({
  resolveLlmModel: vi.fn(async () => "test-model"),
  createConfiguredLlmService: vi.fn(async () => ({
    callJson,
    getProvider: () => "test",
    getBaseUrl: () => "http://test",
  })),
}));

vi.mock("./profile", () => ({
  getProfile: vi.fn(async () => ({
    basics: { name: "Ana Pop", label: "Procurement Specialist" },
  })),
}));

const DAY = 24 * 60 * 60 * 1000;

describe.sequential("follow-ups service", () => {
  let tempDir: string;
  let jobsRepo: typeof import("../repositories/jobs");
  let followUps: typeof import("./follow-ups");

  beforeEach(async () => {
    vi.resetModules();
    callJson.mockReset();
    tempDir = await mkdtemp(join(tmpdir(), "job-ops-follow-ups-"));
    process.env.DATA_DIR = tempDir;
    process.env.NODE_ENV = "test";
    await import("../db/migrate");
    jobsRepo = await import("../repositories/jobs");
    followUps = await import("./follow-ups");
  });

  afterEach(async () => {
    const { closeDb } = await import("../db/index");
    closeDb();
    await rm(tempDir, { recursive: true, force: true });
  });

  async function appliedJob(id: number, daysAgo: number, extra = {}) {
    const job = await jobsRepo.createJob({
      source: "manual",
      title: `Buyer ${id}`,
      employer: "Acme",
      jobUrl: `https://example.com/job/${id}`,
      jobDescription: "Cumpărări strategice și negociere cu furnizorii.",
      emails: "hr@acme.ro, other@acme.ro",
      ...extra,
    });
    await jobsRepo.updateJob(job.id, {
      status: "applied",
      appliedAt: new Date(Date.now() - daysAgo * DAY).toISOString(),
    });
    return job;
  }

  it("lists applied jobs older than the threshold, oldest first", async () => {
    const old = await appliedJob(1, 12);
    const due = await appliedJob(2, 8);
    await appliedJob(3, 2);
    await jobsRepo.createJob({
      source: "manual",
      title: "Not applied",
      employer: "Beta",
      jobUrl: "https://example.com/job/4",
    });

    const items = await followUps.listDueFollowUps({ afterDays: 7 });

    expect(items.map((item) => item.jobId)).toEqual([old.id, due.id]);
    expect(items[0]).toMatchObject({
      title: "Buyer 1",
      employer: "Acme",
      daysSinceApplied: 12,
      contactEmail: "hr@acme.ro",
    });
  });

  it("stops listing a job once its follow-up is marked sent", async () => {
    const job = await appliedJob(1, 10);
    await followUps.markFollowUpSent(job.id, "sent from Gmail");

    expect(await followUps.listDueFollowUps()).toEqual([]);
  });

  it("drafts an email and builds compose links without sending", async () => {
    const job = await appliedJob(1, 9);
    callJson.mockResolvedValue({
      success: true,
      data: {
        subject: "Candidatura Buyer 1",
        body: "Bună ziua,\n\nRevin...\n\nAna Pop",
      },
    });

    const draft = await followUps.draftFollowUpEmail(job.id);

    expect(draft.to).toBe("hr@acme.ro");
    expect(draft.subject).toBe("Candidatura Buyer 1");
    const url = new URL(draft.gmailComposeUrl);
    expect(url.searchParams.get("view")).toBe("cm");
    expect(url.searchParams.get("to")).toBe("hr@acme.ro");
    expect(url.searchParams.get("body")).toContain("Ana Pop");
    expect(draft.mailtoUrl.startsWith("mailto:hr%40acme.ro?subject=")).toBe(
      true,
    );

    const prompt = callJson.mock.calls[0][0].messages[0].content as string;
    expect(prompt).toContain("Ana Pop");
    expect(prompt).toContain("Role: Buyer 1");
    expect(prompt).toContain("Applied: 9 days ago");
  });

  it("refuses to draft for jobs that were never applied to", async () => {
    const job = await jobsRepo.createJob({
      source: "manual",
      title: "Fresh",
      employer: "Beta",
      jobUrl: "https://example.com/job/9",
    });
    await expect(followUps.draftFollowUpEmail(job.id)).rejects.toThrow(
      "not been applied",
    );
  });

  it("surfaces LLM failures as upstream errors", async () => {
    const job = await appliedJob(1, 9);
    callJson.mockResolvedValue({ success: false, error: "rate limited" });
    await expect(followUps.draftFollowUpEmail(job.id)).rejects.toThrow(
      "Could not write the follow-up email",
    );
  });
});

describe("follow-up helpers", () => {
  it("parses contact emails and day counts", async () => {
    const { firstContactEmail, daysSince } = await import("./follow-ups");
    expect(firstContactEmail("Contact: jobs@firma.ro; x")).toBe(
      "jobs@firma.ro",
    );
    expect(firstContactEmail(null)).toBeNull();
    expect(
      daysSince("2026-12-01T00:00:00Z", Date.parse("2026-12-08T12:00:00Z")),
    ).toBe(7);
    expect(daysSince("garbage", Date.now())).toBeNull();
  });
});
