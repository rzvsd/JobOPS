import { existsSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { EMPTY_APPLICANT_FACTS } from "@shared/types";
import type { Browser } from "playwright";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { buildApplicant, type LlmFormAnswers } from "./answers";
import { type AttemptInput, attemptApplication } from "./attempt";
import type { ScannedField } from "./form-scan";

// Needs a real browser: set AUTO_APPLY_CHROMIUM_PATH to run these.
const chromiumPath = process.env.AUTO_APPLY_CHROMIUM_PATH;
const fixture = readFileSync(
  join(__dirname, "__fixtures__", "form.html"),
  "utf8",
);

describe.skipIf(!chromiumPath)("attemptApplication (real browser)", () => {
  let server: Server;
  let browser: Browser;
  let baseUrl = "";
  let submissions: Array<Record<string, unknown>> = [];
  const dir = mkdtempSync(join(tmpdir(), "auto-apply-"));
  const resumePath = join(dir, "resume_job-1.pdf");
  writeFileSync(resumePath, "%PDF-1.4 test");

  beforeAll(async () => {
    server = createServer((req, res) => {
      if (req.method === "POST" && req.url === "/submit") {
        let body = "";
        req.on("data", (chunk) => {
          body += chunk;
        });
        req.on("end", () => {
          submissions.push(JSON.parse(body));
          res.end("ok");
        });
        return;
      }
      if (req.url?.startsWith("/closed")) {
        res.setHeader("content-type", "text/html");
        res.end("<h1>This job is no longer available</h1>");
        return;
      }
      if (req.url?.startsWith("/login")) {
        res.setHeader("content-type", "text/html");
        res.end(
          '<form><label for="e">Email</label><input id="e"><label for="p">Password</label><input id="p" type="password"><button type="submit">Sign in</button></form>',
        );
        return;
      }
      res.setHeader("content-type", "text/html");
      res.end(req.url?.startsWith("/form") ? fixture : "<p>frame</p>");
    });
    await new Promise<void>((resolve) =>
      server.listen(0, "127.0.0.1", resolve),
    );
    baseUrl = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
    const { chromium } = await import("playwright");
    browser = await chromium.launch({
      executablePath: chromiumPath,
      args: ["--no-sandbox"],
    });
  }, 60000);

  afterAll(async () => {
    await browser?.close();
    await new Promise((resolve) => server?.close(resolve));
  });

  const applicant = buildApplicant(
    { basics: { name: "Ana Maria Pop", email: "ana@example.com" } },
    {
      ...EMPTY_APPLICANT_FACTS,
      phone: "+40 700 000 000",
      linkedinUrl: "https://www.linkedin.com/in/ana-pop",
    },
  );

  const goodAnswers = (fields: ScannedField[]): LlmFormAnswers => ({
    coverLetter: "Dear Hiring Team,\n\nI would like to apply.\n\nAna Maria Pop",
    answers: fields.map((field) => {
      const label = field.label.toLowerCase();
      if (label.includes("sponsorship")) {
        return { id: field.id, known: true, answer: "No" };
      }
      if (label.includes("salary")) {
        return {
          id: field.id,
          known: true,
          answer: "60,000 EUR gross per year",
        };
      }
      if (label.includes("why")) {
        return { id: field.id, known: true, answer: "I like logistics." };
      }
      if (label.includes("country")) {
        return { id: field.id, known: true, answer: "Romania" };
      }
      if (label.includes("authorised")) {
        return { id: field.id, known: true, answer: "Yes" };
      }
      return { id: field.id, known: false, answer: "" };
    }),
  });

  const run = (
    path: string,
    overrides: Partial<AttemptInput> = {},
  ): ReturnType<typeof attemptApplication> => {
    submissions = [];
    return attemptApplication({
      browser,
      job: {
        id: "job-1",
        title: "Logistics Analyst",
        employer: "Acme",
        jobDescription: "Plan shipments.",
        location: "Remote",
      },
      target: { kind: "greenhouse", applyUrl: `${baseUrl}${path}` },
      applicant,
      profile: null,
      resumePath,
      screenshotPath: join(dir, "shots", "job-1.jpg"),
      dryRun: false,
      askLlm: async (fields) => goodAnswers(fields),
      submitTimeoutMs: 8000,
      ...overrides,
    });
  };

  it("fills every kind of field, submits and sees the confirmation", async () => {
    const result = await run("/form");
    expect(result.outcome).toBe("submitted");
    expect(result.hasScreenshot).toBe(true);
    expect(existsSync(join(dir, "shots", "job-1.jpg"))).toBe(true);
    expect(submissions).toHaveLength(1);
    expect(submissions[0]).toMatchObject({
      first_name: "Ana",
      last_name: "Maria Pop",
      email: "ana@example.com",
      phone: "+40 700 000 000",
      resume: "resume_job-1.pdf",
      cover: "Cover_Letter_job-1.txt",
      linkedin: "https://www.linkedin.com/in/ana-pop",
      sponsor: "No",
      salary: "60,000 EUR gross per year",
      why: "I like logistics.",
      country: "ro",
      auth: "1",
      gender: "Decline To Self Identify",
      privacy: true,
      news: false,
      honeypot: "",
    });
  }, 60000);

  it("does not submit when a required question has no known answer", async () => {
    const result = await run("/form", {
      askLlm: async (fields) => {
        const answers = goodAnswers(fields);
        return {
          ...answers,
          answers: answers.answers.map((item) =>
            item.answer.includes("EUR")
              ? { ...item, known: false, answer: "" }
              : item,
          ),
        };
      },
    });
    expect(result.outcome).toBe("needs_manual");
    expect(result.reasonCode).toBe("unanswered_question");
    expect(result.reason).toContain("salary expectations");
    expect(submissions).toHaveLength(0);
  }, 60000);

  it("rejects an answer that is not one of the offered choices", async () => {
    const result = await run("/form", {
      askLlm: async (fields) => {
        const answers = goodAnswers(fields);
        return {
          ...answers,
          answers: answers.answers.map((item) =>
            item.answer === "No" ? { ...item, answer: "Maybe later" } : item,
          ),
        };
      },
    });
    expect(result.reasonCode).toBe("unanswered_question");
    expect(submissions).toHaveLength(0);
  }, 60000);

  it("fills but never submits on a test run", async () => {
    const result = await run("/form", { dryRun: true });
    expect(result.outcome).toBe("dry_run");
    expect(submissions).toHaveLength(0);
    expect(
      result.answers.find((item) => item.question.includes("salary"))?.answer,
    ).toBe("60,000 EUR gross per year");
  }, 60000);

  it("hands over when a CAPTCHA appears after Submit", async () => {
    const result = await run("/form?mode=captcha");
    expect(result.outcome).toBe("needs_manual");
    expect(result.reasonCode).toBe("captcha");
  }, 60000);

  it("reports an unconfirmed submit instead of claiming success", async () => {
    const result = await run("/form?mode=silent", { submitTimeoutMs: 4000 });
    expect(result.outcome).toBe("unconfirmed");
  }, 60000);

  it("does not take wording already on the form for a confirmation", async () => {
    // The fixture shows "Thank you for your interest" above the form, and
    // in this mode Submit changes nothing on the page.
    const result = await run("/form?mode=silent", { submitTimeoutMs: 4000 });
    expect(result.outcome).not.toBe("submitted");
  }, 60000);

  it("recognises closed jobs and login walls", async () => {
    expect((await run("/closed")).reasonCode).toBe("job_closed");
    expect((await run("/login")).reasonCode).toBe("login_required");
  }, 60000);
});
