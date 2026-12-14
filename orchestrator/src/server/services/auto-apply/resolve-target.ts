/**
 * Finds the company's application form behind a job-board listing.
 *
 * Many jobs arrive with only a board or careers-page link. The page behind
 * that link usually points at the real form (an "Apply" link, a redirect, an
 * embedded Greenhouse board). This reads the page over plain HTTP, never in
 * the browser, and returns the form only when exactly one supported form is
 * found, so the bot cannot apply to a neighbouring job by mistake.
 */
import { logger } from "@infra/logger";
import { type AtsTarget, detectAtsTarget } from "@shared/auto-apply.js";
import type { Job } from "@shared/types";
import { fetchManualJobPage } from "../manualJobPage";

export type PageFetcher = (
  url: string,
  signal: AbortSignal,
  /** Called with every address requested, redirects included; may throw. */
  onDestination?: (url: URL) => void,
) => Promise<string>;

type JobLinks = Pick<Job, "applicationLink" | "jobUrlDirect" | "jobUrl">;

const FETCH_TIMEOUT_MS = 15000;
const MAX_PAGES_PER_JOB = 2;

/**
 * Boards the bot never reads: LinkedIn bans automation, and the others
 * block it and only ever link back to themselves.
 */
const SKIPPED_HOST_PATTERN =
  /(^|\.)(linkedin\.com|indeed\.com|glassdoor\.[a-z.]+|google\.com|ziprecruiter\.com)$/i;

const ATS_URL_PATTERN =
  /https?:\/\/(?:boards|job-boards)(?:\.eu)?\.greenhouse\.io\/[^\s"'<>\\)]+|https?:\/\/jobs(?:\.eu)?\.lever\.co\/[^\s"'<>\\)]+|https?:\/\/jobs\.ashbyhq\.com\/[^\s"'<>\\)]+|https?:\/\/apply\.workable\.com\/[^\s"'<>\\)]+/gi;

const GREENHOUSE_EMBED_PATTERN =
  /greenhouse\.io\/embed\/job_board(?:\/js)?\?(?:[^"'\s<>]*&(?:amp;)?)?for=([A-Za-z0-9_-]+)/i;

function decodeEntities(text: string): string {
  return text
    .replace(/&amp;/gi, "&")
    .replace(/&#x2f;/gi, "/")
    .replace(/&#47;/g, "/")
    .replace(/\\u002f/gi, "/")
    .replace(/\\\//g, "/");
}

function parseHttpUrl(raw: string | null | undefined): URL | null {
  if (!raw) return null;
  try {
    const url = new URL(raw.trim());
    return url.protocol === "https:" || url.protocol === "http:" ? url : null;
  } catch {
    return null;
  }
}

/** Board and careers pages worth reading for this job, best first. */
export function pagesToRead(job: JobLinks): string[] {
  const pages: string[] = [];
  for (const raw of [job.applicationLink, job.jobUrlDirect, job.jobUrl]) {
    const url = parseHttpUrl(raw);
    if (!url || SKIPPED_HOST_PATTERN.test(url.hostname)) continue;
    const text = url.toString();
    if (!pages.includes(text)) pages.push(text);
  }
  return pages.slice(0, MAX_PAGES_PER_JOB);
}

/**
 * The one supported application form a page points at, or null when it
 * points at none or at several different ones.
 */
export function findAtsTargetInHtml(
  html: string,
  pageUrl: string,
): AtsTarget | null {
  const text = decodeEntities(html);
  const found = new Map<string, AtsTarget>();
  for (const match of text.match(ATS_URL_PATTERN) ?? []) {
    const target = detectAtsTarget(match.replace(/[.,;]+$/, ""));
    if (target) found.set(target.applyUrl, target);
  }

  // A company careers page that embeds Greenhouse: the job id travels in
  // the page address (?gh_jid=123) and the board name in the embed script.
  // It joins the other links, so a page that also links another job's form
  // counts as pointing at several and is refused.
  const jobId = parseHttpUrl(pageUrl)?.searchParams.get("gh_jid");
  const board = text.match(GREENHOUSE_EMBED_PATTERN)?.[1];
  if (board && jobId && /^\d+$/.test(jobId)) {
    const target = detectAtsTarget(
      `https://boards.greenhouse.io/embed/job_app?for=${board}&token=${jobId}`,
    );
    if (target) found.set(target.applyUrl, target);
  }

  return found.size === 1 ? [...found.values()][0] : null;
}

/**
 * Reads the job's listing pages and returns the supported application form
 * they lead to. Never throws: a page that cannot be read is just skipped.
 */
export async function resolveAtsTargetFromPages(
  job: JobLinks & { id?: string },
  fetchPage: PageFetcher = fetchManualJobPage,
): Promise<AtsTarget | null> {
  for (const pageUrl of pagesToRead(job)) {
    try {
      // Redirects are followed, so the page read may not be the one asked
      // for: refuse skipped boards at every hop and remember where we end.
      let finalUrl = pageUrl;
      const html = await fetchPage(
        pageUrl,
        AbortSignal.timeout(FETCH_TIMEOUT_MS),
        (url) => {
          if (SKIPPED_HOST_PATTERN.test(url.hostname)) {
            throw new Error("redirects to a board the bot never reads");
          }
          finalUrl = url.toString();
        },
      );
      const target =
        detectAtsTarget(finalUrl) ?? findAtsTargetInHtml(html, finalUrl);
      if (target) return target;
    } catch (error) {
      logger.debug("Auto-apply could not read a listing page", {
        jobId: job.id,
        message: (error instanceof Error ? error.message : String(error)).slice(
          0,
          200,
        ),
      });
    }
  }
  return null;
}
