/** An applied job that has had no reply and is due a follow-up email. */
export interface FollowUpCandidate {
  jobId: string;
  title: string;
  employer: string;
  appliedAt: string;
  daysSinceApplied: number;
  /** Recruiter/contact address found on the listing, if any. */
  contactEmail: string | null;
  jobUrl: string;
}

export interface FollowUpDraft {
  jobId: string;
  to: string | null;
  subject: string;
  body: string;
  /** Opens Gmail's compose window pre-filled; nothing is sent until the user presses Send. */
  gmailComposeUrl: string;
  mailtoUrl: string;
}

export const DEFAULT_FOLLOW_UP_AFTER_DAYS = 7;
