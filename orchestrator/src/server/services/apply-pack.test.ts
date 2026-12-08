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

const LLM_REPLY = {
  coverLetter: "Dear hiring team,\n\nI would like to apply.\n\nAna Pop",
  shortIntro: "Procurement specialist with SAP MM experience.",
  answers: [
    { question: "Why this company?", answer: "Because of your supply chain." },
    { question: "", answer: "dropped" },
  ],
};

describe.sequential("apply pack service", () => {
  let tempDir: string;
  let jobsRepo: typeof import("../repositories/jobs");
  let applyPack: typeof import("./apply-pack");

  beforeEach(async () => {
    vi.resetModules();
    callJson.mockReset();
    tempDir = await mkdtemp(join(tmpdir(), "job-ops-apply-pack-"));
    process.env.DATA_DIR = tempDir;
    process.env.NODE_ENV = "test";
    await import("../db/migrate");
    jobsRepo = await import("../repositories/jobs");
    applyPack = await import("./apply-pack");
  });

  afterEach(async () => {
    const { closeDb } = await import("../db/index");
    closeDb();
    await rm(tempDir, { recursive: true, force: true });
  });

  async function makeJob(extra = {}) {
    return jobsRepo.createJob({
      source: "manual",
      title: "Strategic Buyer",
      employer: "Acme",
      jobUrl: "https://board.example/job/1",
      jobDescription: "<p>Cumpărări strategice și negociere cu furnizorii.</p>",
      ...extra,
    });
  }

  it("writes a pack, saves it as one note and reuses that note", async () => {
    callJson.mockResolvedValue({ success: true, data: LLM_REPLY });
    const job = await makeJob({
      applicationLink: "https://careers.acme.ro/apply/1",
    });

    const first = await applyPack.generateApplyPack(job.id);
    expect(first.coverLetter).toContain("Dear hiring team");
    expect(first.answers).toHaveLength(1);
    expect(first.applicationUrl).toBe("https://careers.acme.ro/apply/1");
    expect(first.checkYourself.length).toBeGreaterThan(0);

    const prompt = callJson.mock.calls[0][0].messages[0].content as string;
    expect(prompt).toContain("Strategic Buyer");
    expect(prompt).toContain("Ana Pop");
    expect(prompt).not.toContain("<p>");

    const second = await applyPack.generateApplyPack(job.id);
    expect(second.noteId).toBe(first.noteId);
    const notes = await jobsRepo.listJobNotes(job.id);
    expect(notes).toHaveLength(1);
    expect(notes[0].content).toContain("Cover letter");
  });

  it("falls back to the job URL when there is no application link", async () => {
    callJson.mockResolvedValue({ success: true, data: LLM_REPLY });
    const job = await makeJob();
    const pack = await applyPack.generateApplyPack(job.id);
    expect(pack.applicationUrl).toBe("https://board.example/job/1");
  });

  it("refuses a job without a description", async () => {
    const job = await makeJob({ jobDescription: "" });
    await expect(applyPack.generateApplyPack(job.id)).rejects.toThrow(
      /no description/,
    );
    expect(callJson).not.toHaveBeenCalled();
  });

  it("reports an AI failure", async () => {
    callJson.mockResolvedValue({ success: false, error: "rate limited" });
    const job = await makeJob();
    await expect(applyPack.generateApplyPack(job.id)).rejects.toThrow(
      /Could not write/,
    );
  });
});
