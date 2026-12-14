/**
 * Auto-apply: after jobs are scored and their CVs tailored, the bot submits
 * the company's own application form where it can (Greenhouse, Lever, Ashby,
 * Workable). A job that only has a board link is followed to the company's
 * form first (see resolve-target). Every attempt is saved as an "Auto-apply" note on the job, which
 * is what the "Applied by bot" and "Needs you" lists read.
 *
 * Guard rails: off until switched on, a daily cap, a minimum match score,
 * one attempt per job, never the same role at the same company twice, and
 * screening answers only from the facts sheet and the resume.
 */
import { existsSync } from "node:fs";
import { join } from "node:path";
import { badRequest, notFound } from "@infra/errors";
import { logger } from "@infra/logger";
import { getDataDir } from "@server/config/dataDir";
import { db, schema } from "@server/db/index";
import * as jobsRepo from "@server/repositories/jobs";
import {
  getPrivateDataScope,
  privateDataScopeFilter,
} from "@server/tenancy/private-scope";
import { detectAtsTargetForJob } from "@shared/auto-apply.js";
import { localDateAndHour } from "@shared/search-reach.js";
import {
  AUTO_APPLY_NOTE_TITLE,
  type AutoApplyListItem,
  type AutoApplyOverview,
  type AutoApplyRecord,
  type AutoApplyRunSummary,
  type Job,
} from "@shared/types";
import { and, eq } from "drizzle-orm";
import type { Browser } from "playwright";
import { transitionStage } from "../applicationTracking";
import { createConfiguredLlmService, resolveLlmModel } from "../modelSelection";
import { getPdfPath } from "../pdf";
import { getProfile } from "../profile";
import { getEffectiveSettings } from "../settings";
import {
  buildApplicant,
  buildFormAnswersPrompt,
  FORM_ANSWERS_SCHEMA,
  type LlmFormAnswers,
} from "./answers";
import { attemptApplication } from "./attempt";
import { launchAutoApplyBrowser } from "./browser";
import type { ScannedField } from "./form-scan";
import {
  type PageFetcher,
  pagesToRead,
  resolveAtsTargetFromPages,
} from "./resolve-target";

const { jobNotes } = schema;

/** Upper bound of browser attempts in one run, whatever the cap. */
const MAX_ATTEMPTS_PER_RUN = 30;
/** Upper bound of listing pages read in one run to find company forms. */
const MAX_LOOKUPS_PER_RUN = 60;
const running = new Set<string>();

export function getAutoApplyScreenshotPath(jobId: string): string {
  const scope = getPrivateDataScope();
  const safeId = jobId.replace(/[^A-Za-z0-9_-]/g, "_");
  return join(
    getDataDir(),
    "auto-apply",
    scope.tenantId,
    scope.enforceUserIsolation && scope.userId ? scope.userId : "shared",
    `${safeId}.jpg`,
  );
}

function parseRecord(content: string): AutoApplyRecord | null {
  try {
    const parsed = JSON.parse(content) as AutoApplyRecord;
    return parsed && typeof parsed.outcome === "string" ? parsed : null;
  } catch {
    return null;
  }
}

async function listRecords(): Promise<Map<string, AutoApplyRecord>> {
  const rows = await db
    .select({ jobId: jobNotes.jobId, content: jobNotes.content })
    .from(jobNotes)
    .where(
      and(
        privateDataScopeFilter(jobNotes),
        eq(jobNotes.title, AUTO_APPLY_NOTE_TITLE),
      ),
    );
  const records = new Map<string, AutoApplyRecord>();
  for (const row of rows) {
    const record = parseRecord(row.content);
    if (record) records.set(row.jobId, { ...record, jobId: row.jobId });
  }
  return records;
}

async function saveRecord(record: AutoApplyRecord): Promise<void> {
  const content = JSON.stringify(record);
  const existing = (await jobsRepo.listJobNotes(record.jobId)).find(
    (note) => note.title === AUTO_APPLY_NOTE_TITLE,
  );
  if (existing) {
    await jobsRepo.updateJobNote({
      jobId: record.jobId,
      noteId: existing.id,
      title: AUTO_APPLY_NOTE_TITLE,
      content,
    });
  } else {
    await jobsRepo.createJobNote({
      jobId: record.jobId,
      title: AUTO_APPLY_NOTE_TITLE,
      content,
    });
  }
}

function roleKey(job: Pick<Job, "employer" | "title">): string {
  const clean = (text: string) =>
    text
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, " ")
      .trim();
  return `${clean(job.employer)}|${clean(job.title)}`;
}

function applicationUrlOf(job: Job): string {
  return (
    detectAtsTargetForJob(job)?.applyUrl || job.applicationLink || job.jobUrl
  );
}

function toListItem(
  job: Job,
  record: AutoApplyRecord | null,
): AutoApplyListItem {
  return {
    jobId: job.id,
    title: job.title,
    employer: job.employer,
    location: job.location,
    suitabilityScore: job.suitabilityScore,
    applicationUrl: applicationUrlOf(job),
    appliedAt: job.appliedAt,
    hasPdf: Boolean(job.pdfPath),
    record,
  };
}

function submittedToday(records: Iterable<AutoApplyRecord>, now: Date): number {
  const today = localDateAndHour(now).date;
  let count = 0;
  for (const record of records) {
    // An unconfirmed submit may have gone through, so it counts too.
    if (record.outcome !== "submitted" && record.outcome !== "unconfirmed") {
      continue;
    }
    const at = new Date(record.attemptedAt);
    if (!Number.isNaN(at.getTime()) && localDateAndHour(at).date === today) {
      count += 1;
    }
  }
  return count;
}

export async function getAutoApplyOverview(
  now: Date = new Date(),
): Promise<AutoApplyOverview> {
  const [settings, records, jobs] = await Promise.all([
    getEffectiveSettings(),
    listRecords(),
    jobsRepo.getAllJobs(["ready", "applied", "in_progress"]),
  ]);
  const byScore = (a: AutoApplyListItem, b: AutoApplyListItem) =>
    (b.suitabilityScore ?? -1) - (a.suitabilityScore ?? -1);
  const appliedByBot = jobs
    .filter((job) => records.get(job.id)?.outcome === "submitted")
    .map((job) => toListItem(job, records.get(job.id) ?? null))
    .sort((a, b) =>
      (b.record?.attemptedAt ?? "").localeCompare(a.record?.attemptedAt ?? ""),
    );
  const needsYou = jobs
    .filter((job) => job.status === "ready")
    .map((job) => {
      const record = records.get(job.id) ?? null;
      // A test run is not a real attempt.
      return toListItem(job, record?.outcome === "dry_run" ? null : record);
    })
    .sort(byScore);
  return {
    enabled: settings.autoApplyEnabled.value,
    dailyCap: settings.autoApplyDailyCap.value,
    minScore: settings.autoApplyMinScore.value,
    submittedToday: submittedToday(records.values(), now),
    running: running.has(getPrivateDataScope().scopeKey),
    appliedByBot,
    needsYou,
  };
}

async function markApplied(job: Job, at: Date): Promise<void> {
  transitionStage(
    job.id,
    "applied",
    Math.floor(at.getTime() / 1000),
    { eventLabel: "Applied by the bot", actor: "system" },
    null,
  );
  await jobsRepo.updateJob(job.id, {
    status: "applied",
    appliedAt: at.toISOString(),
  });
}

async function askLlmForJob(
  job: Job,
  applicant: ReturnType<typeof buildApplicant>,
  profile: Awaited<ReturnType<typeof getProfile>>,
  fields: ScannedField[],
): Promise<LlmFormAnswers> {
  const [model, llm] = await Promise.all([
    resolveLlmModel("tailoring"),
    createConfiguredLlmService("tailoring"),
  ]);
  const result = await llm.callJson<LlmFormAnswers>({
    model,
    messages: [
      {
        role: "user",
        content: buildFormAnswersPrompt({ job, profile, applicant, fields }),
      },
    ],
    jsonSchema: FORM_ANSWERS_SCHEMA,
    maxRetries: 1,
    jobId: job.id,
  });
  if (!result.success) {
    throw new Error(`LLM call failed: ${result.error.slice(0, 200)}`);
  }
  return {
    coverLetter: String(result.data.coverLetter ?? ""),
    answers: Array.isArray(result.data.answers) ? result.data.answers : [],
  };
}

type Dependencies = {
  launchBrowser?: () => Promise<Browser>;
  attempt?: typeof attemptApplication;
  /** Reads a listing page to find the company's form behind it. */
  fetchPage?: PageFetcher;
  now?: () => Date;
};

async function applyToOneJob(args: {
  job: Job;
  browser: () => Promise<Browser>;
  attempt: typeof attemptApplication;
  fetchPage?: PageFetcher;
  dryRun: boolean;
  now: Date;
}): Promise<AutoApplyRecord> {
  const { job } = args;
  let target = detectAtsTargetForJob(job);
  if (!target) {
    target = await resolveAtsTargetFromPages(job, args.fetchPage);
    if (target) {
      // Remember the form so the lists and "open form" lead straight to it.
      await jobsRepo.updateJob(job.id, { applicationLink: target.applyUrl });
      logger.info("Auto-apply found the company form behind a listing", {
        jobId: job.id,
        ats: target.kind,
      });
    }
  }
  const base = {
    jobId: job.id,
    ats: target?.kind ?? null,
    applicationUrl: target?.applyUrl ?? applicationUrlOf(job),
    attemptedAt: args.now.toISOString(),
  };
  const manual = (
    reasonCode: AutoApplyRecord["reasonCode"],
    reason: string,
  ): AutoApplyRecord => ({
    ...base,
    outcome: "needs_manual",
    reasonCode,
    reason,
    answers: [],
    hasScreenshot: false,
  });

  if (!target) {
    return manual(
      "unsupported_site",
      /linkedin\.com/i.test(base.applicationUrl)
        ? "LinkedIn job: the bot never applies through LinkedIn."
        : "This job does not lead to an application form the bot can fill (it handles Greenhouse, Lever, Ashby and Workable).",
    );
  }
  const resumePath = getPdfPath(job.id);
  if (!job.pdfPath || !existsSync(resumePath)) {
    return manual("no_cv", "The tailored CV for this job is not ready yet.");
  }

  const [profile, settings] = await Promise.all([
    getProfile(),
    getEffectiveSettings(),
  ]);
  const applicant = buildApplicant(profile, settings.applicantFacts.value);
  if (!applicant.fullName || !applicant.email) {
    return manual(
      "unanswered_question",
      "Your resume has no name or email address, so the bot cannot identify you on the form.",
    );
  }

  const result = await args.attempt({
    browser: await args.browser(),
    job,
    target,
    applicant,
    profile,
    resumePath,
    screenshotPath: getAutoApplyScreenshotPath(job.id),
    dryRun: args.dryRun,
    askLlm: (fields) => askLlmForJob(job, applicant, profile, fields),
  });
  return { ...base, ...result };
}

/**
 * Applies to the best ready jobs of the active workspace until the daily cap
 * is reached. Jobs the bot cannot apply to get a record with the reason.
 */
export async function runAutoApply(
  dependencies: Dependencies = {},
): Promise<AutoApplyRunSummary> {
  const scopeKey = getPrivateDataScope().scopeKey;
  const summary: AutoApplyRunSummary = {
    attempted: 0,
    submitted: 0,
    needsManual: 0,
    stoppedBy: "no_more_jobs",
  };
  const settings = await getEffectiveSettings();
  if (!settings.autoApplyEnabled.value) {
    return { ...summary, stoppedBy: "disabled" };
  }
  if (running.has(scopeKey)) return { ...summary, stoppedBy: "busy" };
  running.add(scopeKey);

  const now = dependencies.now ?? (() => new Date());
  const attempt = dependencies.attempt ?? attemptApplication;
  let browser: Browser | null = null;
  const getBrowser = async () => {
    browser ??= await (dependencies.launchBrowser ?? launchAutoApplyBrowser)();
    return browser;
  };

  try {
    const records = await listRecords();
    const cap = settings.autoApplyDailyCap.value;
    const minScore = settings.autoApplyMinScore.value;
    let sentToday = submittedToday(records.values(), now());

    const allJobs = await jobsRepo.getAllJobs([
      "ready",
      "applied",
      "in_progress",
    ]);
    // An unconfirmed submit may have gone through, so its role is taken too.
    const appliedRoles = new Set(
      allJobs
        .filter(
          (job) =>
            job.status !== "ready" ||
            records.get(job.id)?.outcome === "unconfirmed",
        )
        .map(roleKey),
    );
    const candidates = allJobs
      .filter(
        (job) =>
          job.status === "ready" &&
          (job.suitabilityScore ?? 0) >= minScore &&
          (!records.has(job.id) || records.get(job.id)?.outcome === "dry_run"),
      )
      .sort((a, b) => (b.suitabilityScore ?? 0) - (a.suitabilityScore ?? 0));

    let browserAttempts = 0;
    let lookups = 0;
    for (const job of candidates) {
      if (sentToday >= cap) {
        summary.stoppedBy = "cap";
        break;
      }
      if (browserAttempts >= MAX_ATTEMPTS_PER_RUN) {
        summary.stoppedBy = "attempt_limit";
        break;
      }

      let record: AutoApplyRecord;
      if (appliedRoles.has(roleKey(job))) {
        record = {
          jobId: job.id,
          outcome: "needs_manual",
          ats: detectAtsTargetForJob(job)?.kind ?? null,
          reasonCode: "unsupported_site",
          reason:
            "You already applied to this role at this company, so the bot skipped it.",
          applicationUrl: applicationUrlOf(job),
          answers: [],
          hasScreenshot: false,
          attemptedAt: now().toISOString(),
        };
      } else {
        if (detectAtsTargetForJob(job)) {
          browserAttempts += 1;
        } else if (pagesToRead(job).length > 0) {
          // Out of page reads for this run: leave the job for the next one.
          if (lookups >= MAX_LOOKUPS_PER_RUN) continue;
          lookups += 1;
        }
        try {
          record = await applyToOneJob({
            job,
            browser: getBrowser,
            attempt,
            fetchPage: dependencies.fetchPage,
            dryRun: false,
            now: now(),
          });
          if (record.ats && !detectAtsTargetForJob(job)) browserAttempts += 1;
        } catch (error) {
          const message =
            error instanceof Error ? error.message : String(error);
          logger.warn("Auto-apply could not start an attempt", {
            jobId: job.id,
            message: message.slice(0, 300),
          });
          record = {
            jobId: job.id,
            outcome: "needs_manual",
            ats: detectAtsTargetForJob(job)?.kind ?? null,
            reasonCode: "error",
            reason: `The bot could not start (${message.slice(0, 140)}).`,
            applicationUrl: applicationUrlOf(job),
            answers: [],
            hasScreenshot: false,
            attemptedAt: now().toISOString(),
          };
        }
      }

      await saveRecord(record);
      summary.attempted += 1;
      if (record.outcome === "submitted") {
        await markApplied(job, new Date(record.attemptedAt));
        appliedRoles.add(roleKey(job));
        summary.submitted += 1;
        sentToday += 1;
      } else {
        if (record.outcome === "unconfirmed") {
          sentToday += 1;
          appliedRoles.add(roleKey(job));
        }
        summary.needsManual += 1;
      }
      logger.info("Auto-apply attempt finished", {
        jobId: job.id,
        outcome: record.outcome,
        reasonCode: record.reasonCode,
        ats: record.ats,
      });
    }
    return summary;
  } finally {
    running.delete(scopeKey);
    await (browser as Browser | null)?.close().catch(() => undefined);
  }
}

/** Fills one job's form and photographs it without submitting. */
export async function testAutoApply(
  jobId: string,
  dependencies: Dependencies = {},
): Promise<AutoApplyRecord> {
  const job = await jobsRepo.getJobById(jobId);
  if (!job) throw notFound("Job not found");
  if (job.status !== "ready") {
    throw badRequest("Only jobs that are ready to apply can be tested");
  }
  const scopeKey = getPrivateDataScope().scopeKey;
  if (running.has(scopeKey)) {
    throw badRequest("The bot is busy applying; try again in a few minutes");
  }
  running.add(scopeKey);
  let browser: Browser | null = null;
  try {
    const record = await applyToOneJob({
      job,
      browser: async () => {
        browser ??= await (
          dependencies.launchBrowser ?? launchAutoApplyBrowser
        )();
        return browser;
      },
      attempt: dependencies.attempt ?? attemptApplication,
      fetchPage: dependencies.fetchPage,
      dryRun: true,
      now: (dependencies.now ?? (() => new Date()))(),
    });
    // Keep a real result if there is one; a test must not hide it.
    const existing = (await listRecords()).get(job.id);
    if (!existing || existing.outcome === "dry_run") {
      await saveRecord(
        record.outcome === "dry_run"
          ? record
          : { ...record, outcome: "dry_run" },
      );
    }
    return record;
  } finally {
    running.delete(scopeKey);
    await (browser as Browser | null)?.close().catch(() => undefined);
  }
}
