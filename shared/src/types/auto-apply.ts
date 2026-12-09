/** Company application systems whose public forms the bot can fill. */
export type AtsKind = "greenhouse" | "lever" | "ashby" | "workable";

export type AutoApplyOutcome =
  /** The form was submitted and the site confirmed it. */
  | "submitted"
  /** The bot could not apply; the user has to. */
  | "needs_manual"
  /** Submit was pressed but no confirmation was seen; the user must check. */
  | "unconfirmed"
  /** Test run: the form was filled and photographed, never submitted. */
  | "dry_run";

export type AutoApplyReasonCode =
  | "unsupported_site"
  | "no_cv"
  | "captcha"
  | "login_required"
  | "verification_code"
  | "unanswered_question"
  | "form_not_found"
  | "validation_error"
  | "no_confirmation"
  | "job_closed"
  | "ai_unavailable"
  | "error";

/** What happened the last time the bot tried one job. Stored as a job note. */
export interface AutoApplyRecord {
  jobId: string;
  outcome: AutoApplyOutcome;
  ats: AtsKind | null;
  reasonCode: AutoApplyReasonCode | null;
  /** Plain-language reason shown in the "Needs you" list. */
  reason: string | null;
  applicationUrl: string;
  /** Questions and the answers the bot gave (or could not give). */
  answers: Array<{ question: string; answer: string | null }>;
  hasScreenshot: boolean;
  attemptedAt: string;
}

/**
 * Facts only the applicant knows. Screening questions are answered from
 * these and from the resume, never guessed.
 */
export interface ApplicantFacts {
  phone: string;
  city: string;
  country: string;
  linkedinUrl: string;
  websiteUrl: string;
  salaryExpectation: string;
  noticePeriod: string;
  workAuthorization: string;
  needsSponsorship: string;
  willingToRelocate: string;
  yearsOfExperience: string;
  languages: string;
  /** Free text: anything else the bot may state as fact. */
  otherFacts: string;
}

export const APPLICANT_FACT_KEYS = [
  "phone",
  "city",
  "country",
  "linkedinUrl",
  "websiteUrl",
  "salaryExpectation",
  "noticePeriod",
  "workAuthorization",
  "needsSponsorship",
  "willingToRelocate",
  "yearsOfExperience",
  "languages",
  "otherFacts",
] as const satisfies readonly (keyof ApplicantFacts)[];

export const EMPTY_APPLICANT_FACTS: ApplicantFacts = {
  phone: "",
  city: "",
  country: "",
  linkedinUrl: "",
  websiteUrl: "",
  salaryExpectation: "",
  noticePeriod: "",
  workAuthorization: "",
  needsSponsorship: "",
  willingToRelocate: "",
  yearsOfExperience: "",
  languages: "",
  otherFacts: "",
};

export interface AutoApplyListItem {
  jobId: string;
  title: string;
  employer: string;
  location: string | null;
  suitabilityScore: number | null;
  applicationUrl: string;
  appliedAt: string | null;
  hasPdf: boolean;
  /** Null when the bot has not tried this job yet. */
  record: AutoApplyRecord | null;
}

export interface AutoApplyOverview {
  enabled: boolean;
  dailyCap: number;
  minScore: number;
  submittedToday: number;
  running: boolean;
  appliedByBot: AutoApplyListItem[];
  needsYou: AutoApplyListItem[];
}

export interface AutoApplyRunSummary {
  attempted: number;
  submitted: number;
  needsManual: number;
  stoppedBy: "cap" | "no_more_jobs" | "disabled" | "busy" | "attempt_limit";
}

export const AUTO_APPLY_NOTE_TITLE = "Auto-apply";
export const AUTO_APPLY_DEFAULT_DAILY_CAP = 10;
export const AUTO_APPLY_MAX_DAILY_CAP = 25;
export const AUTO_APPLY_DEFAULT_MIN_SCORE = 70;
