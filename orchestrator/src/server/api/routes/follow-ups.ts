import { badRequest } from "@infra/errors";
import { asyncRoute, fail, ok } from "@infra/http";
import { logger } from "@infra/logger";
import {
  draftFollowUpEmail,
  listDueFollowUps,
  markFollowUpSent,
} from "@server/services/follow-ups";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

export const followUpsRouter = Router();

const listQuerySchema = z.object({
  afterDays: z.coerce.number().int().min(1).max(90).optional(),
});
const paramsSchema = z.object({ jobId: z.string().trim().min(1).max(255) });
const sentBodySchema = z
  .object({ note: z.string().max(2000).optional() })
  .strict();

function getRequestId(res: Response): string {
  return String(res.getHeader("x-request-id") || "unknown");
}

followUpsRouter.get(
  "/",
  asyncRoute(async (req: Request, res: Response) => {
    const parsed = listQuerySchema.safeParse(req.query);
    if (!parsed.success) {
      fail(res, badRequest(parsed.error.message, parsed.error.flatten()));
      return;
    }
    const items = await listDueFollowUps({ afterDays: parsed.data.afterDays });
    ok(res, { items });
  }),
);

followUpsRouter.post(
  "/:jobId/draft",
  asyncRoute(async (req: Request, res: Response) => {
    const parsed = paramsSchema.safeParse(req.params);
    if (!parsed.success) {
      fail(res, badRequest(parsed.error.message));
      return;
    }
    const draft = await draftFollowUpEmail(parsed.data.jobId);
    logger.info("Follow-up drafted", {
      route: "POST /api/follow-ups/:jobId/draft",
      jobId: parsed.data.jobId,
      requestId: getRequestId(res),
    });
    ok(res, draft);
  }),
);

followUpsRouter.post(
  "/:jobId/sent",
  asyncRoute(async (req: Request, res: Response) => {
    const params = paramsSchema.safeParse(req.params);
    const body = sentBodySchema.safeParse(req.body ?? {});
    if (!params.success || !body.success) {
      fail(res, badRequest("Invalid request"));
      return;
    }
    await markFollowUpSent(params.data.jobId, body.data.note);
    logger.info("Follow-up marked sent", {
      route: "POST /api/follow-ups/:jobId/sent",
      jobId: params.data.jobId,
      requestId: getRequestId(res),
    });
    ok(res, { jobId: params.data.jobId });
  }),
);
