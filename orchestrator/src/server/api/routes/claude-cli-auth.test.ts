import type { Server } from "node:http";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  cancelClaudeLogin: vi.fn(),
  getClaudeCliAuthState: vi.fn(),
  getClaudeLoginSnapshot: vi.fn(),
  startClaudeLogin: vi.fn(),
  submitClaudeLoginCode: vi.fn(),
}));

vi.mock("@server/services/llm/claude-cli/login", () => mocks);

import { startServer, stopServer } from "./test-utils";

const idle = { status: "idle", loginUrl: null, message: null, startedAt: null };
const waiting = {
  status: "waiting_for_code",
  loginUrl: "https://claude.com/cai/oauth/authorize?state=abc",
  message: null,
  startedAt: "2026-12-11T10:00:00.000Z",
};

describe.sequential("Claude CLI sign-in routes", () => {
  let server: Server;
  let baseUrl: string;
  let closeDb: () => void;
  let tempDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    mocks.getClaudeLoginSnapshot.mockReturnValue(idle);
    mocks.getClaudeCliAuthState.mockResolvedValue({
      loggedIn: false,
      authMethod: null,
      loginExpiresAt: null,
    });
    ({ server, baseUrl, closeDb, tempDir } = await startServer());
  });

  afterEach(async () => {
    await stopServer({ server, closeDb, tempDir });
  });

  const post = (path: string, body: unknown = {}) =>
    fetch(`${baseUrl}/api/claude-cli-auth${path}`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify(body),
    });

  it("reports the sign-in state", async () => {
    const res = await fetch(`${baseUrl}/api/claude-cli-auth`);
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(body.ok).toBe(true);
    expect(body.data.loggedIn).toBe(false);
    expect(body.data.flow.status).toBe("idle");
  });

  it("starts a sign-in and returns the link", async () => {
    mocks.startClaudeLogin.mockResolvedValue(waiting);
    mocks.getClaudeLoginSnapshot.mockReturnValue(waiting);

    const res = await post("/start");
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.startClaudeLogin).toHaveBeenCalledOnce();
    expect(body.data.flow.loginUrl).toBe(waiting.loginUrl);
  });

  it("passes the code on and returns the result", async () => {
    mocks.submitClaudeLoginCode.mockResolvedValue({
      ...idle,
      status: "completed",
      message: "Signed in.",
    });
    mocks.getClaudeCliAuthState.mockResolvedValue({
      loggedIn: true,
      authMethod: "claude.ai",
      loginExpiresAt: null,
    });

    const res = await post("/code", { code: " abc#def " });
    const body = await res.json();

    expect(res.status).toBe(200);
    expect(mocks.submitClaudeLoginCode).toHaveBeenCalledWith("abc#def");
    expect(body.data.loggedIn).toBe(true);
    expect(body.data.flow.status).toBe("completed");
  });

  it("rejects an empty code", async () => {
    const res = await post("/code", { code: "  " });
    const body = await res.json();

    expect(res.status).toBe(400);
    expect(body.ok).toBe(false);
    expect(mocks.submitClaudeLoginCode).not.toHaveBeenCalled();
  });
});

describe.sequential("Claude CLI sign-in routes in demo mode", () => {
  let server: Server;
  let baseUrl: string;
  let closeDb: () => void;
  let tempDir: string;

  beforeEach(async () => {
    vi.clearAllMocks();
    ({ server, baseUrl, closeDb, tempDir } = await startServer({
      env: { DEMO_MODE: "true" },
    }));
  });

  afterEach(async () => {
    await stopServer({ server, closeDb, tempDir });
  });

  it("is closed", async () => {
    const res = await fetch(`${baseUrl}/api/claude-cli-auth/start`, {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: "{}",
    });

    expect(res.status).toBe(403);
    expect(mocks.startClaudeLogin).not.toHaveBeenCalled();
  });
});
