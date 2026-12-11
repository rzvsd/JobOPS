/**
 * Decides what goes into each form field. Identity fields come straight from
 * the resume and the facts sheet. Everything else is answered by the AI from
 * those same sources, and it must say "unknown" instead of guessing.
 */
import type { ApplicantFacts, Job, ResumeProfile } from "@shared/types";
import { stripHtmlTags } from "@shared/utils/string";
import { profileForPrompt } from "../apply-pack";
import type { JsonSchemaDefinition } from "../llm/types";
import type { ScannedField } from "./form-scan";

export type FieldAnswer =
  /** Type or pick this value. Several values for a checkbox group. */
  | { fieldId: string; action: "fill"; value: string; values?: string[] }
  | { fieldId: string; action: "upload"; file: "resume" | "cover_letter" }
  | { fieldId: string; action: "check" }
  | { fieldId: string; action: "skip" }
  /** Required, but nothing truthful to say. Stops the application. */
  | { fieldId: string; action: "unknown" };

export interface Applicant {
  fullName: string;
  firstName: string;
  lastName: string;
  email: string;
  facts: ApplicantFacts;
}

const MAX_DESCRIPTION_CHARS = 5000;
const MAX_PROMPT_OPTIONS = 60;

export function buildApplicant(
  profile: ResumeProfile | null,
  facts: ApplicantFacts,
): Applicant {
  const fullName = (profile?.basics?.name ?? "").replace(/\s+/g, " ").trim();
  const parts = fullName.split(" ").filter(Boolean);
  return {
    fullName,
    firstName: parts[0] ?? "",
    lastName: parts.slice(1).join(" "),
    email: (profile?.basics?.email ?? "").trim(),
    // Blank facts fall back to what the CV already states, never to a guess.
    facts: {
      ...facts,
      phone: facts.phone || (profile?.basics?.phone ?? "").trim(),
      city: facts.city || (profile?.basics?.location?.city ?? "").trim(),
      linkedinUrl: facts.linkedinUrl || linkedinFromProfile(profile),
    },
  };
}

function linkedinFromProfile(profile: ResumeProfile | null): string {
  for (const entry of profile?.basics?.profiles ?? []) {
    const url = (entry.url ?? "").trim();
    if (/^https?:\/\/([a-z]+\.)?linkedin\.com\//i.test(url)) return url;
  }
  return "";
}

const CONSENT_PATTERN =
  /privacy|data protection|gdpr|personal data|processing of my|terms (and|&) conditions|terms of (use|service)|i (agree|acknowledge|consent|confirm|certify|understand)|have read/i;
const MARKETING_PATTERN =
  /newsletter|marketing|future (opportunities|openings|roles|positions)|talent (pool|community|network)|keep (me|my)|other (roles|positions|opportunities)|sms|text message|whatsapp/i;
const DEMOGRAPHIC_PATTERN =
  /gender|race|ethnic|hispanic|latino|veteran|disab|sexual orientation|pronoun|transgender|date of birth|age range|religio|marital/i;
const DECLINE_PATTERN =
  /decline|prefer not|don'?t wish|do not wish|not to (say|answer|disclose|specify)|rather not|choose not/i;

function identityValue(field: ScannedField, applicant: Applicant): string {
  const label = field.label.toLowerCase();
  const name = field.name.toLowerCase();
  const key = `${label} ${name}`;
  if (field.inputType === "email" || /\be-?mail\b/.test(label)) {
    return applicant.email;
  }
  if (/first name|given name|forename|prenume/.test(key)) {
    return applicant.firstName;
  }
  if (/last name|family name|surname|\bnume de familie\b/.test(key)) {
    return applicant.lastName;
  }
  if (
    /^(full |your |legal )?name$|^full legal name$|^nume( complet)?$/.test(
      label,
    )
  ) {
    return applicant.fullName;
  }
  if (
    (field.inputType === "tel" || /\b(phone|mobile|telefon)\b/.test(label)) &&
    !/country|code|extension/.test(label)
  ) {
    return applicant.facts.phone;
  }
  if (/linkedin/.test(key)) return applicant.facts.linkedinUrl;
  if (/website|portfolio|personal site|github/.test(label)) {
    // Never put the LinkedIn URL where another site is asked for.
    return /github/.test(label) ? "" : applicant.facts.websiteUrl;
  }
  return "";
}

/** Answers that need no AI. Returns the fields still open. */
export function answerKnownFields(
  fields: ScannedField[],
  applicant: Applicant,
): { answers: FieldAnswer[]; open: ScannedField[] } {
  const answers: FieldAnswer[] = [];
  const open: ScannedField[] = [];
  const fileFields = fields.filter((field) => field.kind === "file");
  const resumeField =
    fileFields.find((field) =>
      /resume|résumé|\bcv\b|curriculum/i.test(`${field.label} ${field.name}`),
    ) ?? (fileFields.length === 1 ? fileFields[0] : undefined);

  for (const field of fields) {
    if (field.kind === "file") {
      if (field === resumeField) {
        answers.push({ fieldId: field.id, action: "upload", file: "resume" });
      } else if (/cover/i.test(`${field.label} ${field.name}`)) {
        answers.push({
          fieldId: field.id,
          action: "upload",
          file: "cover_letter",
        });
      } else {
        answers.push({
          fieldId: field.id,
          action: field.required ? "unknown" : "skip",
        });
      }
      continue;
    }

    if (field.kind === "checkbox") {
      if (MARKETING_PATTERN.test(field.label) && !field.required) {
        answers.push({ fieldId: field.id, action: "skip" });
      } else if (CONSENT_PATTERN.test(field.label)) {
        // Consent needed to apply at all. Optional extras stay unticked.
        answers.push({
          fieldId: field.id,
          action: field.required ? "check" : "skip",
        });
      } else {
        open.push(field);
      }
      continue;
    }

    if (DEMOGRAPHIC_PATTERN.test(field.label)) {
      const decline = field.options.find((option) =>
        DECLINE_PATTERN.test(option),
      );
      if (decline) {
        answers.push({ fieldId: field.id, action: "fill", value: decline });
      } else {
        answers.push({
          fieldId: field.id,
          action: field.required ? "unknown" : "skip",
        });
      }
      continue;
    }

    if (field.kind === "text") {
      const value = identityValue(field, applicant);
      if (value) {
        answers.push({ fieldId: field.id, action: "fill", value });
        continue;
      }
    }
    open.push(field);
  }
  return { answers, open };
}

export const FORM_ANSWERS_SCHEMA: JsonSchemaDefinition = {
  name: "application_form_answers",
  schema: {
    type: "object",
    properties: {
      coverLetter: {
        type: "string",
        description: "Cover letter, 180-260 words, plain text",
      },
      answers: {
        type: "array",
        items: {
          type: "object",
          properties: {
            id: { type: "string" },
            known: {
              type: "boolean",
              description:
                "false when the facts and profile do not contain the answer",
            },
            answer: { type: "string" },
          },
          required: ["id", "known", "answer"],
          additionalProperties: false,
        },
      },
    },
    required: ["coverLetter", "answers"],
    additionalProperties: false,
  },
};

export interface LlmFormAnswers {
  coverLetter: string;
  answers: Array<{ id: string; known: boolean; answer: string }>;
}

export function buildFormAnswersPrompt(input: {
  job: Pick<Job, "title" | "employer" | "jobDescription" | "location">;
  profile: ResumeProfile | null;
  applicant: Applicant;
  fields: ScannedField[];
}): string {
  const description = stripHtmlTags(input.job.jobDescription ?? "").slice(
    0,
    MAX_DESCRIPTION_CHARS,
  );
  const facts = Object.fromEntries(
    Object.entries(input.applicant.facts).filter(([, value]) => value),
  );
  const fields = input.fields.map((field) => ({
    id: field.id,
    question: field.label,
    type: field.kind,
    required: field.required,
    ...(field.options.length > 0
      ? {
          options: field.options.slice(0, MAX_PROMPT_OPTIONS),
          ...(field.options.length > MAX_PROMPT_OPTIONS
            ? { moreOptions: field.options.length - MAX_PROMPT_OPTIONS }
            : {}),
        }
      : {}),
  }));
  return [
    "You fill in a job application form for a candidate. Their application is sent without anyone reviewing your answers, so every answer must be true.",
    "",
    "Return one entry in `answers` for every field below, with its id.",
    "",
    "Rules:",
    '- Factual questions (salary, notice period, start date, work permit, sponsorship, relocation, location, years of experience, languages, education, certifications, yes/no screening questions): answer ONLY from CANDIDATE FACTS and the profile. If they do not contain the answer, set known=false and answer "". Never guess, never pick the answer that looks best.',
    "- A yes/no question about a skill or experience may be answered from the profile: yes only if the profile clearly shows it, no if it clearly does not, otherwise known=false.",
    '- Fields with `options`: the answer must be exactly one of the options, copied character for character. For type checkbox_group several options may be given, separated by " | ". If no option is true for the candidate, set known=false. A list with `moreOptions` is cut short (for example countries): answer with the natural value from the facts.',
    '- Type checkbox: answer "yes" to tick it, "no" to leave it.',
    '- Motivation and free-text questions (why this role, why this company, describe your experience, cover letter, additional information): write 60-120 words in first person from the profile and the job description, in the job description\'s language. Never invent employers, titles, dates, numbers, degrees or certifications. For an optional "anything else" field, answer "" with known=true.',
    '- "How did you hear about us": pick or write the job board or "Company website".',
    '- Optional fields you have no true answer for: known=true and answer "".',
    '- coverLetter: 180-260 words, plain text, 3-4 short paragraphs, "Dear Hiring Team,", signed with the candidate\'s name. No salary, no notice period.',
    "- No markdown, no square-bracket placeholders, no mention of AI or automation.",
    "",
    `CANDIDATE FACTS (JSON): ${JSON.stringify({ name: input.applicant.fullName, email: input.applicant.email, ...facts })}`,
    `Candidate profile (JSON): ${profileForPrompt(input.profile)}`,
    "",
    `Role: ${input.job.title}`,
    `Company: ${input.job.employer}`,
    `Job location: ${input.job.location ?? "not stated"}`,
    "Job description:",
    description || "(not available)",
    "",
    `FORM FIELDS (JSON): ${JSON.stringify(fields)}`,
  ].join("\n");
}

function normalize(text: string): string {
  return text.replace(/\s+/g, " ").trim().toLowerCase();
}

/** Exact match first, then a single unambiguous partial match. */
export function matchOption(options: string[], answer: string): string | null {
  const wanted = normalize(answer);
  if (!wanted) return null;
  const exact = options.find((option) => normalize(option) === wanted);
  if (exact) return exact;
  const partial = options.filter(
    (option) =>
      normalize(option).startsWith(wanted) ||
      (wanted.length >= 4 && normalize(option).includes(wanted)),
  );
  return partial.length === 1 ? partial[0] : null;
}

const PLACEHOLDER_PATTERN = /\[[^\]]{2,40}\]|lorem ipsum|as an ai/i;

/** Turns the AI's raw answers into safe actions, one per open field. */
export function resolveLlmAnswers(
  open: ScannedField[],
  llm: LlmFormAnswers,
): FieldAnswer[] {
  const byId = new Map(llm.answers.map((item) => [item.id, item]));
  return open.map((field): FieldAnswer => {
    const item = byId.get(field.id);
    const text = (item?.answer ?? "").trim();
    const missing: FieldAnswer = {
      fieldId: field.id,
      action: field.required ? "unknown" : "skip",
    };
    if (!item || !item.known || PLACEHOLDER_PATTERN.test(text)) return missing;

    if (field.kind === "checkbox") {
      return /^(yes|true|y)$/i.test(text)
        ? { fieldId: field.id, action: "check" }
        : missing;
    }
    if (!text) return missing;

    if (field.kind === "checkbox_group") {
      const values = text
        .split("|")
        .map((part) => matchOption(field.options, part))
        .filter((value): value is string => value !== null);
      return values.length > 0
        ? { fieldId: field.id, action: "fill", value: values[0], values }
        : missing;
    }

    if (field.kind === "select" || field.kind === "radio") {
      const option = matchOption(field.options, text);
      return option
        ? { fieldId: field.id, action: "fill", value: option }
        : missing;
    }

    if (field.kind === "combobox" && field.options.length > 0) {
      const option = matchOption(field.options, text);
      // A long list may be cut short on screen; typing filters it.
      return option
        ? { fieldId: field.id, action: "fill", value: option }
        : field.options.length >= 20
          ? { fieldId: field.id, action: "fill", value: text }
          : missing;
    }

    return { fieldId: field.id, action: "fill", value: text };
  });
}
