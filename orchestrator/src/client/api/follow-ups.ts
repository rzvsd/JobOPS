import type { FollowUpCandidate, FollowUpDraft } from "@shared/types";
import { fetchApi } from "./core";

export async function getDueFollowUps(
  afterDays?: number,
): Promise<{ items: FollowUpCandidate[] }> {
  const query = afterDays ? `?afterDays=${afterDays}` : "";
  return fetchApi<{ items: FollowUpCandidate[] }>(`/follow-ups${query}`);
}

export async function draftFollowUp(jobId: string): Promise<FollowUpDraft> {
  return fetchApi<FollowUpDraft>(
    `/follow-ups/${encodeURIComponent(jobId)}/draft`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function markFollowUpSent(
  jobId: string,
): Promise<{ jobId: string }> {
  return fetchApi<{ jobId: string }>(
    `/follow-ups/${encodeURIComponent(jobId)}/sent`,
    { method: "POST", body: JSON.stringify({}) },
  );
}
