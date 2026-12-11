import { badRequest, forbidden } from "@infra/errors";
import { asyncRoute, fail, ok } from "@infra/http";
import { logger } from "@infra/logger";
import { isSystemAdmin } from "@infra/request-context";
import { getJobOpsAppConfig } from "@server/config/app-mode";
import { isDemoMode } from "@server/config/demo";
import {
  cancelClaudeLogin,
  getClaudeCliAuthState,
  getClaudeLoginSnapshot,
  startClaudeLogin,
  submitClaudeLoginCode,
} from "@server/services/llm/claude-cli/login";
import { type Request, type Response, Router } from "express";
import { z } from "zod";

export const claudeCliAuthRouter = Router();

const codeSchema = z.object({ code: z.string().trim().min(1).max(2000) });

// The CLI's sign-in is shared by the whole server, so only its admin on a
// self-hosted install may see or change it.
function allowed(res: Response): boolean {
  if (
    isDemoMode() ||
    getJobOpsAppConfig().appMode === "hosted" ||
    !isSystemAdmin()
  ) {
    fail(res, forbidden("Claude sign-in is for this server's admin only"));
    return false;
  }
  return true;
}

async function status() {
  const flow = getClaudeLoginSnapshot();
  const auth = await getClaudeCliAuthState();
  return { ...auth, flow };
}

claudeCliAuthRouter.get(
  "/",
  asyncRoute(async (_req: Request, res: Response) => {
    if (!allowed(res)) return;
    ok(res, await status());
  }),
);

claudeCliAuthRouter.post(
  "/start",
  asyncRoute(async (_req: Request, res: Response) => {
    if (!allowed(res)) return;
    const flow = await startClaudeLogin();
    logger.info("Claude CLI sign-in started", {
      route: "POST /api/claude-cli-auth/start",
      status: flow.status,
      requestId: String(res.getHeader("x-request-id") || "unknown"),
    });
    ok(res, await status());
  }),
);

claudeCliAuthRouter.post(
  "/code",
  asyncRoute(async (req: Request, res: Response) => {
    if (!allowed(res)) return;
    const parsed = codeSchema.safeParse(req.body);
    if (!parsed.success) {
      fail(res, badRequest("Paste the code from the Claude page"));
      return;
    }
    const flow = await submitClaudeLoginCode(parsed.data.code);
    const auth = await getClaudeCliAuthState();
    ok(res, { ...auth, flow });
  }),
);

claudeCliAuthRouter.post(
  "/cancel",
  asyncRoute(async (_req: Request, res: Response) => {
    if (!allowed(res)) return;
    cancelClaudeLogin();
    ok(res, await status());
  }),
);
