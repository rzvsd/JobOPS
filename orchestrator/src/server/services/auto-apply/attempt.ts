/**
 * One application attempt: open the company's form, read it, answer it,
 * submit it, and report what happened. Never throws for expected problems;
 * the result says why the job needs the user instead.
 */
import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { logger } from "@infra/logger";
import type { AtsTarget } from "@shared/auto-apply.js";
import type {
  AutoApplyOutcome,
  AutoApplyReasonCode,
  Job,
  ResumeProfile,
} from "@shared/types";
import type { Browser, Page } from "playwright";
import {
  type Applicant,
  answerKnownFields,
  type FieldAnswer,
  type LlmFormAnswers,
  resolveLlmAnswers,
} from "./answers";
import {
  checkPageBeforeFilling,
  FormProblem,
  fillForm,
  findFormScope,
  submitForm,
} from "./form-fill";
import { type ScannedField, scanForm } from "./form-scan";

export interface AttemptResult {
  outcome: AutoApplyOutcome;
  reasonCode: AutoApplyReasonCode | null;
  reason: string | null;
  answers: Array<{ question: string; answer: string | null }>;
  hasScreenshot: boolean;
}

export interface AttemptInput {
  browser: Browser;
  job: Pick<Job, "id" | "title" | "employer" | "jobDescription" | "location">;
  target: AtsTarget;
  applicant: Applicant;
  profile: ResumeProfile | null;
  resumePath: string;
  /** Where the proof screenshot goes. */
  screenshotPath: string;
  /** Fill and photograph, but do not press Submit. */
  dryRun: boolean;
  /** Asks the AI for the fields that need judgement. */
  askLlm: (fields: ScannedField[]) => Promise<LlmFormAnswers>;
  navigationTimeoutMs?: number;
  submitTimeoutMs?: number;
}

const COOKIE_BUTTON_PATTERN =
  /^(accept( all)?( cookies)?|allow all|i agree|agree|got it|ok|decline( all)?|reject( all)?)$/i;

async function dismissCookieBanner(page: Page): Promise<void> {
  const buttons = page.locator(
    '[id*="cookie" i] button, [class*="cookie" i] button, [id*="consent" i] button, [class*="consent" i] button',
  );
  const count = Math.min(await buttons.count().catch(() => 0), 12);
  for (let index = 0; index < count; index += 1) {
    const button = buttons.nth(index);
    const text = ((await button.innerText().catch(() => "")) || "").trim();
    if (!COOKIE_BUTTON_PATTERN.test(text)) continue;
    await button.click({ timeout: 2000 }).catch(() => undefined);
    return;
  }
}

function describeAnswers(
  fields: ScannedField[],
  answers: FieldAnswer[],
): AttemptResult["answers"] {
  const byId = new Map(answers.map((answer) => [answer.fieldId, answer]));
  return fields
    .map((field) => {
      const answer = byId.get(field.id);
      let text: string | null = null;
      if (answer?.action === "fill") {
        text = (answer.values ?? [answer.value]).join(", ");
      } else if (answer?.action === "check") {
        text = "Ticked";
      } else if (answer?.action === "upload") {
        text = answer.file === "resume" ? "Tailored CV" : "Cover letter";
      } else if (answer?.action === "skip") {
        return null;
      }
      return { question: field.label.slice(0, 300), answer: text };
    })
    .filter((item): item is NonNullable<typeof item> => item !== null);
}

async function screenshot(page: Page, path: string): Promise<boolean> {
  try {
    await mkdir(dirname(path), { recursive: true });
    await page.screenshot({ path, fullPage: true, type: "jpeg", quality: 60 });
    return true;
  } catch {
    return false;
  }
}

export async function attemptApplication(
  input: AttemptInput,
): Promise<AttemptResult> {
  const context = await input.browser.newContext({
    viewport: { width: 1280, height: 1600 },
    locale: "en-US",
  });
  const page = await context.newPage();
  let fields: ScannedField[] = [];
  let answers: FieldAnswer[] = [];
  const finish = async (
    outcome: AutoApplyOutcome,
    reasonCode: AutoApplyReasonCode | null,
    reason: string | null,
  ): Promise<AttemptResult> => ({
    outcome,
    reasonCode,
    reason,
    answers: describeAnswers(fields, answers),
    hasScreenshot: await screenshot(page, input.screenshotPath),
  });

  try {
    const response = await page.goto(input.target.applyUrl, {
      waitUntil: "domcontentloaded",
      timeout: input.navigationTimeoutMs ?? 45000,
    });
    if (response && response.status() === 404) {
      return await finish(
        "needs_manual",
        "job_closed",
        "The job page is gone.",
      );
    }
    await page
      .waitForLoadState("networkidle", { timeout: 10000 })
      .catch(() => undefined);
    await dismissCookieBanner(page);

    const scope = await findFormScope(page);
    fields = await scanForm(scope);
    await checkPageBeforeFilling(page, scope, fields);

    const known = answerKnownFields(fields, input.applicant);
    answers = known.answers;
    let coverLetter = "";
    const needsCoverLetter = answers.some(
      (answer) => answer.action === "upload" && answer.file === "cover_letter",
    );
    if (known.open.length > 0 || needsCoverLetter) {
      const llm = await input.askLlm(known.open);
      coverLetter = llm.coverLetter?.trim() ?? "";
      answers = [...answers, ...resolveLlmAnswers(known.open, llm)];
    }

    const byId = new Map(fields.map((field) => [field.id, field]));
    const unanswered = answers
      .filter((answer) => answer.action === "unknown")
      .map((answer) => byId.get(answer.fieldId)?.label ?? "a required field");
    const missingIdentity = fields.filter(
      (field) =>
        field.required &&
        !answers.some(
          (answer) =>
            answer.fieldId === field.id &&
            answer.action !== "skip" &&
            answer.action !== "unknown",
        ),
    );
    for (const field of missingIdentity) {
      if (!unanswered.includes(field.label)) unanswered.push(field.label);
    }
    if (unanswered.length > 0) {
      return await finish(
        "needs_manual",
        "unanswered_question",
        `The form asks something your facts sheet does not cover: ${unanswered
          .slice(0, 4)
          .map((label) => `"${label.slice(0, 120)}"`)
          .join(
            ", ",
          )}${unanswered.length > 4 ? ` and ${unanswered.length - 4} more` : ""}.`,
      );
    }

    let coverLetterPath: string | null = null;
    if (needsCoverLetter && coverLetter) {
      coverLetterPath = join(
        dirname(input.screenshotPath),
        `Cover_Letter_${input.job.id}.txt`,
      );
      await mkdir(dirname(coverLetterPath), { recursive: true });
      await writeFile(coverLetterPath, coverLetter, "utf8");
    }

    await fillForm(scope, fields, answers, {
      resumePath: input.resumePath,
      coverLetterPath,
    });

    if (input.dryRun) {
      return await finish(
        "dry_run",
        null,
        "Test only: the form was filled but not submitted.",
      );
    }

    const result = await submitForm(page, scope, input.submitTimeoutMs);
    if (result.status === "submitted") {
      return await finish("submitted", null, null);
    }
    if (result.status === "unconfirmed") {
      return await finish(
        "unconfirmed",
        "no_confirmation",
        "Submit was pressed but the site showed no confirmation. Check your email before applying again.",
      );
    }
    return await finish("needs_manual", result.code, result.message);
  } catch (error) {
    if (error instanceof FormProblem) {
      return await finish("needs_manual", error.code, error.message);
    }
    const message = error instanceof Error ? error.message : String(error);
    logger.warn("Auto-apply attempt failed", {
      jobId: input.job.id,
      ats: input.target.kind,
      message: message.slice(0, 300),
    });
    const code: AutoApplyReasonCode =
      /LLM|AI |model|provider|API key|CLI/i.test(message)
        ? "ai_unavailable"
        : "error";
    return await finish(
      "needs_manual",
      code,
      code === "ai_unavailable"
        ? "The AI could not be reached to answer the form's questions."
        : `The bot hit a technical problem on this form (${message.slice(0, 140)}).`,
    );
  } finally {
    await context.close().catch(() => undefined);
  }
}
