import { badRequest } from "@infra/errors";
import { asyncRoute, fail, ok } from "@infra/http";
import { logger } from "@infra/logger";
import { generateApplyPack } from "@server/services/apply-pack";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

export const applyPackRouter = Router();

const paramsSchema = z.object({ jobId: z.string().trim().min(1).max(255) });

applyPackRouter.post(
  "/:jobId",
  asyncRoute(async (req: Request, res: Response) => {
    const parsed = paramsSchema.safeParse(req.params);
    if (!parsed.success) {
      fail(res, badRequest(parsed.error.message));
      return;
    }
    const pack = await generateApplyPack(parsed.data.jobId);
    logger.info("Apply pack generated", {
      route: "POST /api/apply-pack/:jobId",
      jobId: parsed.data.jobId,
      requestId: String(res.getHeader("x-request-id") || "unknown"),
    });
    ok(res, pack);
  }),
);
