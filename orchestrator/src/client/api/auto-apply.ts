import type { AutoApplyOverview, AutoApplyRecord } from "@shared/types";
import { fetchApi, fetchBlobApi } from "./core";

export async function getAutoApplyOverview(): Promise<AutoApplyOverview> {
  return fetchApi<AutoApplyOverview>("/auto-apply");
}

export async function startAutoApplyRun(): Promise<{ started: boolean }> {
  return fetchApi<{ started: boolean }>("/auto-apply/run", {
    method: "POST",
    body: JSON.stringify({}),
  });
}

export async function testAutoApply(jobId: string): Promise<AutoApplyRecord> {
  return fetchApi<AutoApplyRecord>(
    `/auto-apply/${encodeURIComponent(jobId)}/test`,
    { method: "POST", body: JSON.stringify({}) },
  );
}

export async function getAutoApplyScreenshot(jobId: string): Promise<Blob> {
  return fetchBlobApi(`/auto-apply/${encodeURIComponent(jobId)}/screenshot`);
}
