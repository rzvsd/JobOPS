/**
 * Daily automatic pipeline run. Every few minutes it checks each workspace;
 * when the workspace's autoRunHour has passed (Europe/Bucharest time) and it
 * has not run today, it starts a normal pipeline run for that workspace.
 */
import { logger } from "@infra/logger";
import { runWithRequestContext } from "@infra/request-context";
import { getJobOpsAppConfig } from "@server/config/app-mode";
import { isDemoMode } from "@server/config/demo";
import { getPrivateDataScope } from "@server/tenancy/private-scope";
import { isAutoRunDue, localDateAndHour } from "@shared/search-reach.js";
import type { AutoApplyRunSummary } from "@shared/types";
import { eq } from "drizzle-orm";
import { db, schema } from "../db/index";
import { runPipeline } from "../pipeline/index";
import * as settingsRepo from "../repositories/settings";
import { runAutoApply } from "./auto-apply";

const CHECK_INTERVAL_MS = 5 * 60 * 1000;
// A run can pause (for example waiting for AI settings). Stop waiting for it
// after this long so other workspaces still get their daily run.
const MAX_WAIT_PER_RUN_MS = 3 * 60 * 60 * 1000;

type Workspace = { tenantId: string; userId: string; username: string };

let timer: ReturnType<typeof setInterval> | null = null;
let ticking = false;

async function listWorkspaces(): Promise<Workspace[]> {
  const rows = await db
    .select({
      tenantId: schema.tenantMemberships.tenantId,
      userId: schema.tenantMemberships.userId,
      username: schema.users.username,
    })
    .from(schema.tenantMemberships)
    .innerJoin(
      schema.users,
      eq(schema.users.id, schema.tenantMemberships.userId),
    )
    .where(eq(schema.users.isDisabled, false));
  return rows;
}

export async function runDueAutoRuns(
  now: Date = new Date(),
  run: typeof runPipeline = runPipeline,
  autoApply: () => Promise<AutoApplyRunSummary> = () => runAutoApply(),
): Promise<string[]> {
  const started: string[] = [];
  const seenScopes = new Set<string>();

  for (const workspace of await listWorkspaces()) {
    await runWithRequestContext(
      {
        requestId: `auto-run-${now.toISOString()}`,
        tenantId: workspace.tenantId,
        userId: workspace.userId,
        username: workspace.username,
      },
      async () => {
        const scopeKey = getPrivateDataScope().scopeKey;
        if (seenScopes.has(scopeKey)) return;
        seenScopes.add(scopeKey);

        const hourRaw = await settingsRepo.getSetting("autoRunHour");
        const hour = hourRaw ? Number.parseInt(hourRaw, 10) : Number.NaN;
        const lastRunDate = await settingsRepo.getSetting("autoRunLastDate");
        if (
          !isAutoRunDue({
            now,
            hour: Number.isNaN(hour) ? null : hour,
            lastRunDate,
          })
        ) {
          return;
        }

        // Mark first so a crash or a long run never starts twice a day.
        await settingsRepo.setSetting(
          "autoRunLastDate",
          localDateAndHour(now).date,
        );
        logger.info("Starting daily automatic run", {
          username: workspace.username,
        });
        started.push(workspace.username);
        const result = await Promise.race([
          run().catch((error: unknown) => ({
            success: false,
            error: error instanceof Error ? error.message : String(error),
          })),
          new Promise<{ success: false; error: string }>((resolve) => {
            setTimeout(
              () => resolve({ success: false, error: "still running" }),
              MAX_WAIT_PER_RUN_MS,
            ).unref?.();
          }),
        ]);
        if (!result.success) {
          logger.warn("Daily automatic run did not finish", {
            username: workspace.username,
            error: result.error,
          });
        }
        // Apply to what is ready, including jobs tailored on earlier days.
        try {
          const applied = await autoApply();
          if (applied.stoppedBy !== "disabled") {
            logger.info("Daily auto-apply finished", {
              username: workspace.username,
              ...applied,
            });
          }
        } catch (error) {
          logger.warn("Daily auto-apply failed", {
            username: workspace.username,
            error: error instanceof Error ? error.message : String(error),
          });
        }
      },
    );
  }
  return started;
}

export function startAutoRunScheduler(): void {
  if (timer || isDemoMode() || getJobOpsAppConfig().appMode === "hosted") {
    return;
  }
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      await runDueAutoRuns();
    } catch (error) {
      logger.warn("Automatic run check failed", {
        error: error instanceof Error ? error.message : String(error),
      });
    } finally {
      ticking = false;
    }
  };
  timer = setInterval(() => void tick(), CHECK_INTERVAL_MS);
  timer.unref?.();
  setTimeout(() => void tick(), 60_000).unref?.();
}

export function stopAutoRunScheduler(): void {
  if (timer) clearInterval(timer);
  timer = null;
}
