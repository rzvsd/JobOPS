/**
 * Apply pack: a cover letter, a short intro and answers to the questions
 * application forms usually ask, written for one job from the user's profile.
 * The pack is saved as a job note so it survives reloads. Nothing is
 * submitted anywhere: the user fills the company's form and presses Submit.
 */

import { badRequest, notFound, upstreamError } from "@infra/errors";
import { logger } from "@infra/logger";
import * as jobsRepo from "@server/repositories/jobs";
import {
  APPLY_PACK_NOTE_TITLE,
  type ApplyPack,
  type ApplyPackAnswer,
  type Job,
  type ResumeProfile,
} from "@shared/types";
import { stripHtmlTags } from "@shared/utils/string";
import type { JsonSchemaDefinition } from "./llm/types";
import { createConfiguredLlmService, resolveLlmModel } from "./modelSelection";
import { getProfile } from "./profile";

const MAX_DESCRIPTION_CHARS = 6000;
const MAX_PROFILE_CHARS = 8000;

export const STANDARD_QUESTIONS = [
  "Why are you interested in this role?",
  "Why do you want to work for this company?",
  "Describe your most relevant experience for this position.",
  "What is your greatest strength for this role?",
] as const;

/** Facts no model should invent; the UI lists them for the user to fill in. */
export const CHECK_YOURSELF = [
  "Salary expectation",
  "Notice period / earliest start date",
  "Right to work and relocation",
  "Exact dates and references",
];

const APPLY_PACK_SCHEMA: JsonSchemaDefinition = {
  name: "apply_pack",
  schema: {
    type: "object",
    properties: {
      coverLetter: {
        type: "string",
        description: "Cover letter, 180-260 words, plain text with paragraphs",
      },
      shortIntro: {
        type: "string",
        description: "First-person intro of at most 300 characters",
      },
      answers: {
        type: "array",
        items: {
          type: "object",
          properties: {
            question: { type: "string" },
            answer: { type: "string" },
          },
          required: ["question", "answer"],
          additionalProperties: false,
        },
      },
    },
    required: ["coverLetter", "shortIntro", "answers"],
    additionalProperties: false,
  },
};

export function profileForPrompt(profile: ResumeProfile | null): string {
  const relevant = {
    name: profile?.basics?.name,
    headline: profile?.basics?.label ?? profile?.basics?.headline,
    summary:
      profile?.basics?.summary ?? profile?.sections?.summary?.content ?? null,
    experience: profile?.sections?.experience?.items?.map((item) => ({
      company: item.company,
      position: item.position,
      summary: item.summary,
    })),
    skills: profile?.sections?.skills?.items?.map((item) => ({
      name: item.name,
      keywords: item.keywords,
    })),
  };
  return JSON.stringify(relevant).slice(0, MAX_PROFILE_CHARS);
}

export function buildApplyPackPrompt(input: {
  job: Pick<Job, "title" | "employer" | "jobDescription">;
  profileJson: string;
  candidateName: string;
}): string {
  const description = stripHtmlTags(input.job.jobDescription ?? "").slice(
    0,
    MAX_DESCRIPTION_CHARS,
  );
  return [
    "You help a candidate fill in a company's job application form.",
    "Write, from the candidate's profile and the job description:",
    '1. coverLetter: 180-260 words, plain text, 3-4 short paragraphs, greeting "Dear Hiring Team," (or the Romanian equivalent), signed with the candidate\'s name.',
    "2. shortIntro: at most 300 characters, first person.",
    "3. answers: one answer of 60-120 words to each question below, in the same order, with the question text copied exactly.",
    "",
    "Rules:",
    "- Write in the job description's language (Romanian or English). If unsure, use English.",
    "- Use only facts from the profile. Never invent employers, titles, dates, numbers, degrees or certifications.",
    "- Do not state salary, notice period, availability or work authorization.",
    "- No markdown, no placeholders in square brackets, no mention of AI.",
    "",
    "Questions:",
    ...STANDARD_QUESTIONS.map((question, index) => `${index + 1}. ${question}`),
    "",
    `Candidate name: ${input.candidateName}`,
    `Candidate profile (JSON): ${input.profileJson}`,
    "",
    `Role: ${input.job.title}`,
    `Company: ${input.job.employer}`,
    "Job description:",
    description || "(not available)",
  ].join("\n");
}

export function formatApplyPackNote(
  pack: Pick<
    ApplyPack,
    "coverLetter" | "shortIntro" | "answers" | "checkYourself"
  >,
): string {
  return [
    "## Cover letter",
    "",
    pack.coverLetter,
    "",
    "## Short intro",
    "",
    pack.shortIntro,
    "",
    "## Answers",
    "",
    ...pack.answers.flatMap((item) => [
      `**${item.question}**`,
      "",
      item.answer,
      "",
    ]),
    "## Check yourself before submitting",
    "",
    ...pack.checkYourself.map((item) => `- ${item}`),
  ].join("\n");
}

function cleanAnswers(raw: unknown): ApplyPackAnswer[] {
  if (!Array.isArray(raw)) return [];
  return raw
    .map((item) => ({
      question: String(item?.question ?? "").trim(),
      answer: String(item?.answer ?? "").trim(),
    }))
    .filter((item) => item.question && item.answer);
}

export async function generateApplyPack(jobId: string): Promise<ApplyPack> {
  const job = await jobsRepo.getJobById(jobId);
  if (!job) throw notFound("Job not found");
  if (!job.jobDescription?.trim()) {
    throw badRequest("This job has no description to write from");
  }

  const profile = await getProfile();
  const candidateName = profile?.basics?.name?.trim() || "the candidate";
  const prompt = buildApplyPackPrompt({
    job,
    profileJson: profileForPrompt(profile),
    candidateName,
  });

  const [model, llm] = await Promise.all([
    resolveLlmModel("tailoring"),
    createConfiguredLlmService("tailoring"),
  ]);
  const result = await llm.callJson<{
    coverLetter: string;
    shortIntro: string;
    answers: ApplyPackAnswer[];
  }>({
    model,
    messages: [{ role: "user", content: prompt }],
    jsonSchema: APPLY_PACK_SCHEMA,
  });
  if (!result.success) {
    logger.warn("Apply pack generation failed", {
      jobId,
      provider: llm.getProvider(),
    });
    throw upstreamError("Could not write the apply pack", {
      reason: result.error.slice(0, 200),
    });
  }

  const coverLetter = result.data.coverLetter?.trim() ?? "";
  if (!coverLetter)
    throw upstreamError("The AI returned an empty cover letter");
  const shortIntro = (result.data.shortIntro?.trim() ?? "").slice(0, 300);
  const answers = cleanAnswers(result.data.answers);
  const content = formatApplyPackNote({
    coverLetter,
    shortIntro,
    answers,
    checkYourself: CHECK_YOURSELF,
  });

  const existing = (await jobsRepo.listJobNotes(job.id)).find(
    (note) => note.title === APPLY_PACK_NOTE_TITLE,
  );
  const note = existing
    ? await jobsRepo.updateJobNote({
        jobId: job.id,
        noteId: existing.id,
        title: APPLY_PACK_NOTE_TITLE,
        content,
      })
    : await jobsRepo.createJobNote({
        jobId: job.id,
        title: APPLY_PACK_NOTE_TITLE,
        content,
      });

  return {
    jobId: job.id,
    coverLetter,
    shortIntro,
    answers,
    checkYourself: CHECK_YOURSELF,
    applicationUrl: job.applicationLink || job.jobUrl,
    noteId: note?.id ?? existing?.id ?? "",
    generatedAt: new Date().toISOString(),
  };
}
