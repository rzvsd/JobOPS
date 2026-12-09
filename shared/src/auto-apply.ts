/**
 * Auto-apply helpers shared by server and client: recognising a company
 * application form from its URL, and cleaning the applicant facts sheet.
 */
import {
  APPLICANT_FACT_KEYS,
  type ApplicantFacts,
  type AtsKind,
  EMPTY_APPLICANT_FACTS,
} from "./types/auto-apply";

export interface AtsTarget {
  kind: AtsKind;
  /** URL of the page that holds the application form. */
  applyUrl: string;
}

function parseUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

function trimSlash(path: string): string {
  return path.replace(/\/+$/, "");
}

/**
 * Recognises Greenhouse, Lever, Ashby and Workable job pages. Returns null
 * for everything else (LinkedIn, Workday, company sites, job boards).
 */
export function detectAtsTarget(
  raw: string | null | undefined,
): AtsTarget | null {
  const url = parseUrl(raw);
  if (!url) return null;
  const host = url.hostname.toLowerCase();
  const path = trimSlash(url.pathname);

  if (
    host === "boards.greenhouse.io" ||
    host === "job-boards.greenhouse.io" ||
    host === "boards.eu.greenhouse.io" ||
    host === "job-boards.eu.greenhouse.io"
  ) {
    // /{company}/jobs/{id} holds the form on the same page.
    if (/^\/[^/]+\/jobs\/\d+$/.test(path) || /^\/embed\/job_app$/.test(path)) {
      return { kind: "greenhouse", applyUrl: url.toString() };
    }
    return null;
  }

  if (host === "jobs.lever.co" || host === "jobs.eu.lever.co") {
    const match = path.match(/^\/([^/]+)\/([0-9a-f-]{36})(\/apply)?$/i);
    if (!match) return null;
    return {
      kind: "lever",
      applyUrl: `${url.origin}/${match[1]}/${match[2]}/apply`,
    };
  }

  if (host === "jobs.ashbyhq.com") {
    const match = path.match(/^\/([^/]+)\/([0-9a-f-]{36})(\/application)?$/i);
    if (!match) return null;
    return {
      kind: "ashby",
      applyUrl: `${url.origin}/${match[1]}/${match[2]}/application`,
    };
  }

  if (host === "apply.workable.com") {
    const match = path.match(/^\/([^/]+)\/j\/([A-Za-z0-9]+)(\/apply)?$/);
    if (!match) return null;
    return {
      kind: "workable",
      applyUrl: `${url.origin}/${match[1]}/j/${match[2]}/apply/`,
    };
  }

  return null;
}

/** First supported application form among a job's links. */
export function detectAtsTargetForJob(job: {
  applicationLink?: string | null;
  jobUrlDirect?: string | null;
  jobUrl?: string | null;
}): AtsTarget | null {
  return (
    detectAtsTarget(job.applicationLink) ??
    detectAtsTarget(job.jobUrlDirect) ??
    detectAtsTarget(job.jobUrl)
  );
}

const MAX_FACT_CHARS = 300;
const MAX_OTHER_FACTS_CHARS = 3000;

export function normalizeApplicantFacts(raw: unknown): ApplicantFacts {
  const source =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  const facts: ApplicantFacts = { ...EMPTY_APPLICANT_FACTS };
  for (const key of APPLICANT_FACT_KEYS) {
    const value = source[key];
    if (typeof value !== "string") continue;
    facts[key] = value
      .trim()
      .slice(0, key === "otherFacts" ? MAX_OTHER_FACTS_CHARS : MAX_FACT_CHARS);
  }
  return facts;
}
