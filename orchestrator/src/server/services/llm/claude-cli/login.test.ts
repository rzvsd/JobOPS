import { EventEmitter } from "node:events";
import { PassThrough } from "node:stream";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  cancelClaudeLogin,
  getClaudeCliAuthState,
  getClaudeLoginSnapshot,
  startClaudeLogin,
  submitClaudeLoginCode,
} from "./login";

type SpawnArg = Parameters<typeof startClaudeLogin>[0];

function fakeProc() {
  const proc = new EventEmitter() as EventEmitter & {
    stdout: PassThrough;
    stderr: PassThrough;
    stdin: PassThrough;
    killed: boolean;
    kill: ReturnType<typeof vi.fn>;
    written: string[];
  };
  proc.stdout = new PassThrough();
  proc.stderr = new PassThrough();
  proc.stdin = new PassThrough();
  proc.killed = false;
  proc.kill = vi.fn(() => {
    proc.killed = true;
    return true;
  });
  proc.written = [];
  proc.stdin.on("data", (chunk) => proc.written.push(String(chunk)));
  return proc;
}

const LINK = "https://claude.com/cai/oauth/authorize?code=true&state=abc";

async function startWith(proc: ReturnType<typeof fakeProc>) {
  const spawnFn = vi.fn(() => {
    setTimeout(() => {
      proc.stdout.write(
        `Opening browser to sign in…\nIf the browser didn't open, visit: ${LINK}\n`,
      );
    }, 0);
    return proc;
  });
  const flow = await startClaudeLogin(spawnFn as unknown as SpawnArg);
  return { flow, spawnFn };
}

describe("Claude CLI sign-in", () => {
  afterEach(() => {
    cancelClaudeLogin();
  });

  it("starts the unmodified CLI and shows the link it prints", async () => {
    const proc = fakeProc();
    const { flow, spawnFn } = await startWith(proc);

    expect(spawnFn).toHaveBeenCalledWith(
      "claude",
      ["auth", "login"],
      expect.anything(),
    );
    expect(flow.status).toBe("waiting_for_code");
    expect(flow.loginUrl).toBe(LINK);
  });

  it("hands the pasted code to the CLI and reports success", async () => {
    const proc = fakeProc();
    await startWith(proc);

    const pending = submitClaudeLoginCode("  abc123#state  ");
    await vi.waitFor(() =>
      expect(proc.written.join("")).toBe("abc123#state\n"),
    );
    proc.stdout.write("Login successful.\n");
    await new Promise((resolve) => setTimeout(resolve, 0));
    proc.emit("exit", 0);
    const flow = await pending;

    expect(flow.status).toBe("completed");
    expect(flow.loginUrl).toBeNull();
    expect(getClaudeLoginSnapshot().status).toBe("completed");
  });

  it("explains a rejected code without leaking CLI output", async () => {
    const proc = fakeProc();
    await startWith(proc);

    const pending = submitClaudeLoginCode("wrong");
    proc.stderr.write("Login failed: Request failed with status code 400\n");
    await new Promise((resolve) => setTimeout(resolve, 0));
    proc.emit("exit", 1);
    const flow = await pending;

    expect(flow.status).toBe("failed");
    expect(flow.message).toMatch(/did not accept the code/);
  });

  it("refuses a code with spaces and keeps waiting", async () => {
    const proc = fakeProc();
    await startWith(proc);

    const flow = await submitClaudeLoginCode("abc def");

    expect(flow.status).toBe("waiting_for_code");
    expect(flow.message).toMatch(/does not look like the code/);
    expect(proc.written).toEqual([]);
  });

  it("fails when no sign-in is waiting", async () => {
    const flow = await submitClaudeLoginCode("abc");
    expect(flow.status).toBe("failed");
  });

  it("reports a missing CLI", async () => {
    const proc = fakeProc();
    const spawnFn = vi.fn(() => {
      setTimeout(() => {
        proc.emit(
          "error",
          Object.assign(new Error("spawn claude ENOENT"), { code: "ENOENT" }),
        );
      }, 0);
      return proc;
    });
    const flow = await startClaudeLogin(spawnFn as unknown as SpawnArg);

    expect(flow.status).toBe("failed");
    expect(flow.message).toBe("Claude Code is not installed on this server.");
  });

  it("reads the signed-in state from `claude auth status`", async () => {
    const proc = fakeProc();
    const spawnFn = vi.fn(() => {
      setTimeout(() => {
        proc.stdout.write(
          JSON.stringify({
            loggedIn: true,
            authMethod: "claude.ai",
            loginExpiresAt: "2027-01-01T00:00:00.000Z",
            email: "someone@example.com",
          }),
        );
        setTimeout(() => proc.emit("exit", 0), 0);
      }, 0);
      return proc;
    });
    const state = await getClaudeCliAuthState(spawnFn as unknown as SpawnArg);

    expect(state).toEqual({
      loggedIn: true,
      authMethod: "claude.ai",
      loginExpiresAt: "2027-01-01T00:00:00.000Z",
    });
  });
});
