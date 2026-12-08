export interface ApplyPackAnswer {
  question: string;
  answer: string;
}

/** Everything needed to fill in a company's application form by hand. */
export interface ApplyPack {
  jobId: string;
  coverLetter: string;
  /** About 300 characters, for "short introduction" style form fields. */
  shortIntro: string;
  answers: ApplyPackAnswer[];
  /** Facts the form may ask for that the AI must not guess. */
  checkYourself: string[];
  applicationUrl: string;
  /** The job note the pack was saved to. */
  noteId: string;
  generatedAt: string;
}

export const APPLY_PACK_NOTE_TITLE = "Apply pack";
