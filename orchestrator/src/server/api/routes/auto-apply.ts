import { existsSync } from "node:fs";
import { badRequest, notFound } from "@infra/errors";
import { asyncRoute, fail, ok } from "@infra/http";
import { logger } from "@infra/logger";
import { isDemoMode } from "@server/config/demo";
import {
  getAutoApplyOverview,
  getAutoApplyScreenshotPath,
  runAutoApply,
  testAutoApply,
} from "@server/services/auto-apply";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

export const autoApplyRouter = Router();

const paramsSchema = z.object({ jobId: z.string().trim().min(1).max(255) });

function getRequestId(res: Response): string {
  return String(res.getHeader("x-request-id") || "unknown");
}

autoApplyRouter.get(
  "/",
  asyncRoute(async (_req: Request, res: Response) => {
    ok(res, await getAutoApplyOverview());
  }),
);

// Applying takes minutes, so the run continues after the response.
autoApplyRouter.post(
  "/run",
  asyncRoute(async (_req: Request, res: Response) => {
    if (isDemoMode()) {
      fail(res, badRequest("Auto-apply is not available in the demo"));
      return;
    }
    const overview = await getAutoApplyOverview();
    if (!overview.enabled) {
      fail(res, badRequest("Switch auto-apply on in Settings first"));
      return;
    }
    const requestId = getRequestId(res);
    if (!overview.running) {
      void runAutoApply()
        .then((summary) =>
          logger.info("Auto-apply run finished", {
            route: "POST /api/auto-apply/run",
            requestId,
            ...summary,
          }),
        )
        .catch((error: unknown) =>
          logger.warn("Auto-apply run failed", {
            route: "POST /api/auto-apply/run",
            requestId,
            message: error instanceof Error ? error.message : String(error),
          }),
        );
    }
    ok(res, { started: true });
  }),
);

autoApplyRouter.post(
  "/:jobId/test",
  asyncRoute(async (req: Request, res: Response) => {
    const parsed = paramsSchema.safeParse(req.params);
    if (!parsed.success) {
      fail(res, badRequest(parsed.error.message));
      return;
    }
    if (isDemoMode()) {
      fail(res, badRequest("Auto-apply is not available in the demo"));
      return;
    }
    const record = await testAutoApply(parsed.data.jobId);
    logger.info("Auto-apply test finished", {
      route: "POST /api/auto-apply/:jobId/test",
      jobId: parsed.data.jobId,
      outcome: record.outcome,
      reasonCode: record.reasonCode,
      requestId: getRequestId(res),
    });
    ok(res, record);
  }),
);

autoApplyRouter.get(
  "/:jobId/screenshot",
  asyncRoute(async (req: Request, res: Response) => {
    const parsed = paramsSchema.safeParse(req.params);
    if (!parsed.success) {
      fail(res, badRequest(parsed.error.message));
      return;
    }
    const path = getAutoApplyScreenshotPath(parsed.data.jobId);
    if (!existsSync(path)) {
      fail(res, notFound("No screenshot for this job"));
      return;
    }
    res.setHeader("Cache-Control", "no-store");
    res.sendFile(path, (error) => {
      if (error && !res.headersSent)
        fail(res, notFound("Screenshot not found"));
    });
  }),
);
