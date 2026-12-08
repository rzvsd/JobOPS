import type { ApplyPack } from "@shared/types";
import { fetchApi } from "./core";

export async function generateApplyPack(jobId: string): Promise<ApplyPack> {
  return fetchApi<ApplyPack>(`/apply-pack/${encodeURIComponent(jobId)}`, {
    method: "POST",
    body: JSON.stringify({}),
  });
}
