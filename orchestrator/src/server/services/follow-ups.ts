/**
 * Follow-up emails for applications that got no reply.
 *
 * A job is due when it is still at the "applied" status, was applied to at
 * least N days ago, has no linked reply email, has no outcome, and has no
 * completed follow-up task yet. Drafts are written by the configured LLM and
 * returned as a Gmail compose link: nothing is ever sent automatically.
 */

import { randomUUID } from "node:crypto";
import { badRequest, notFound, upstreamError } from "@infra/errors";
import { logger } from "@infra/logger";
import * as jobsRepo from "@server/repositories/jobs";
import { listPostApplicationMessagesForJob } from "@server/repositories/post-application-messages";
import {
  DEFAULT_FOLLOW_UP_AFTER_DAYS,
  type FollowUpCandidate,
  type FollowUpDraft,
  type Job,
} from "@shared/types";
import { and, eq, inArray } from "drizzle-orm";
import { db, schema } from "../db/index";
import {
  getPrivateDataScope,
  privateDataScopeFilter,
} from "../tenancy/private-scope";
import type { JsonSchemaDefinition } from "./llm/types";
import { createConfiguredLlmService, resolveLlmModel } from "./modelSelection";
import { getProfile } from "./profile";

const { tasks } = schema;
const DAY_MS = 24 * 60 * 60 * 1000;
const EMAIL_PATTERN = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i;
const MAX_DESCRIPTION_CHARS = 4000;

export function firstContactEmail(
  emails: string | null | undefined,
): string | null {
  const match = emails?.match(EMAIL_PATTERN);
  return match ? match[0] : null;
}

export function daysSince(
  iso: string | null | undefined,
  now: number,
): number | null {
  if (!iso) return null;
  const time = Date.parse(iso);
  if (!Number.isFinite(time)) return null;
  return Math.floor((now - time) / DAY_MS);
}

async function jobIdsWithCompletedFollowUp(
  jobIds: string[],
): Promise<Set<string>> {
  if (!jobIds.length) return new Set();
  const rows = await db
    .select({ applicationId: tasks.applicationId })
    .from(tasks)
    .where(
      and(
        privateDataScopeFilter(tasks),
        inArray(tasks.applicationId, jobIds),
        eq(tasks.type, "follow_up"),
        eq(tasks.isCompleted, true),
      ),
    );
  return new Set(rows.map((row) => row.applicationId));
}

async function hasReplyEmail(jobId: string): Promise<boolean> {
  const result = await listPostApplicationMessagesForJob(jobId, 1);
  return result.total > 0;
}

export async function listDueFollowUps(
  options: { afterDays?: number; now?: number } = {},
): Promise<FollowUpCandidate[]> {
  const afterDays = options.afterDays ?? DEFAULT_FOLLOW_UP_AFTER_DAYS;
  const now = options.now ?? Date.now();
  const applied = (await jobsRepo.getAllJobs(["applied"])).filter(
    (job) => !job.outcome && !job.closedAt,
  );

  const aged = applied
    .map((job) => ({ job, days: daysSince(job.appliedAt, now) }))
    .filter(
      (entry): entry is { job: Job; days: number } =>
        entry.days !== null && entry.days >= afterDays,
    );
  const followedUp = await jobIdsWithCompletedFollowUp(
    aged.map(({ job }) => job.id),
  );

  const due: FollowUpCandidate[] = [];
  for (const { job, days } of aged) {
    if (followedUp.has(job.id)) continue;
    if (await hasReplyEmail(job.id)) continue;
    due.push({
      jobId: job.id,
      title: job.title,
      employer: job.employer,
      appliedAt: job.appliedAt as string,
      daysSinceApplied: days,
      contactEmail: firstContactEmail(job.emails),
      jobUrl: job.applicationLink || job.jobUrl,
    });
  }
  return due.sort((a, b) => b.daysSinceApplied - a.daysSinceApplied);
}

const FOLLOW_UP_SCHEMA: JsonSchemaDefinition = {
  name: "follow_up_email",
  schema: {
    type: "object",
    properties: {
      subject: { type: "string", description: "Short email subject line" },
      body: {
        type: "string",
        description: "Plain-text email body with greeting and sign-off",
      },
    },
    required: ["subject", "body"],
    additionalProperties: false,
  },
};

export function buildFollowUpPrompt(input: {
  candidateName: string;
  headline: string | null;
  job: Pick<Job, "title" | "employer" | "jobDescription" | "appliedAt">;
  daysSinceApplied: number | null;
}): string {
  const description = (input.job.jobDescription ?? "").slice(
    0,
    MAX_DESCRIPTION_CHARS,
  );
  return [
    "Write a short, polite follow-up email about a job application that has had no reply.",
    "",
    "Rules:",
    "- 70 to 120 words. Plain text, no markdown, no placeholders in square brackets.",
    "- Write in the same language as the job description (Romanian or English). If unsure, use English.",
    "- Restate interest in the role, mention one or two concrete strengths that match the job, and ask about next steps.",
    "- Do not invent facts, numbers, names or experience. Do not mention AI.",
    '- Greeting: a neutral one such as "Hello," / "Bună ziua," (no recipient name is known).',
    `- Sign off with the candidate's name: ${input.candidateName}.`,
    "",
    `Candidate: ${input.candidateName}${input.headline ? ` (${input.headline})` : ""}`,
    `Role: ${input.job.title}`,
    `Company: ${input.job.employer}`,
    input.daysSinceApplied !== null
      ? `Applied: ${input.daysSinceApplied} days ago`
      : "Applied: recently",
    "",
    "Job description:",
    description || "(not available)",
  ].join("\n");
}

export function buildComposeUrls(draft: {
  to: string | null;
  subject: string;
  body: string;
}): { gmailComposeUrl: string; mailtoUrl: string } {
  const gmail = new URL("https://mail.google.com/mail/");
  gmail.searchParams.set("view", "cm");
  gmail.searchParams.set("fs", "1");
  if (draft.to) gmail.searchParams.set("to", draft.to);
  gmail.searchParams.set("su", draft.subject);
  gmail.searchParams.set("body", draft.body);

  const mailto = `mailto:${draft.to ? encodeURIComponent(draft.to) : ""}?subject=${encodeURIComponent(
    draft.subject,
  )}&body=${encodeURIComponent(draft.body)}`;
  return { gmailComposeUrl: gmail.toString(), mailtoUrl: mailto };
}

export async function draftFollowUpEmail(
  jobId: string,
  options: { now?: number } = {},
): Promise<FollowUpDraft> {
  const job = await jobsRepo.getJobById(jobId);
  if (!job) throw notFound("Job not found");
  if (!job.appliedAt) throw badRequest("This job has not been applied to yet");

  const profile = await getProfile();
  const candidateName = profile?.basics?.name?.trim() || "the candidate";
  const headline = job.tailoredHeadline || profile?.basics?.label || null;
  const prompt = buildFollowUpPrompt({
    candidateName,
    headline,
    job,
    daysSinceApplied: daysSince(job.appliedAt, options.now ?? Date.now()),
  });

  const [model, llm] = await Promise.all([
    resolveLlmModel("tailoring"),
    createConfiguredLlmService("tailoring"),
  ]);
  const result = await llm.callJson<{ subject: string; body: string }>({
    model,
    messages: [{ role: "user", content: prompt }],
    jsonSchema: FOLLOW_UP_SCHEMA,
  });
  if (!result.success) {
    logger.warn("Follow-up draft failed", {
      jobId,
      provider: llm.getProvider(),
    });
    throw upstreamError("Could not write the follow-up email", {
      reason: result.error.slice(0, 200),
    });
  }

  const subject =
    result.data.subject?.trim() || `Follow-up: ${job.title} application`;
  const body = result.data.body?.trim() ?? "";
  if (!body) throw upstreamError("The AI returned an empty email");

  const to = firstContactEmail(job.emails);
  return {
    jobId,
    to,
    subject,
    body,
    ...buildComposeUrls({ to, subject, body }),
  };
}

/** Records that the follow-up was sent, so the job stops showing as due. */
export async function markFollowUpSent(
  jobId: string,
  note?: string,
): Promise<void> {
  const job = await jobsRepo.getJobById(jobId);
  if (!job) throw notFound("Job not found");
  const scope = getPrivateDataScope();
  await db
    .insert(tasks)
    .values({
      id: randomUUID(),
      tenantId: scope.tenantId,
      userId: scope.userId,
      applicationId: job.id,
      type: "follow_up",
      title: "Follow-up email sent",
      dueDate: Date.now(),
      isCompleted: true,
      notes: note?.slice(0, 2000) ?? null,
    })
    .run();
}
