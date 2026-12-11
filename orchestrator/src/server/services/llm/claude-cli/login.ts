/**
 * Signs the Claude Code CLI in from the JobOps screen instead of a terminal.
 *
 * JobOps only starts the unmodified CLI (`claude auth login`), shows the link
 * the CLI prints, and hands the code the user pastes back to the CLI. The
 * sign-in itself happens on Anthropic's page, and the CLI stores its own
 * credentials; JobOps never sees or keeps them.
 */
import { type ChildProcessWithoutNullStreams, spawn } from "node:child_process";
import { logger } from "@infra/logger";

export type ClaudeLoginFlowStatus =
  | "idle"
  | "waiting_for_code"
  | "verifying"
  | "completed"
  | "failed";

export interface ClaudeLoginSnapshot {
  status: ClaudeLoginFlowStatus;
  loginUrl: string | null;
  message: string | null;
  startedAt: string | null;
}

export interface ClaudeCliAuthState {
  loggedIn: boolean;
  authMethod: string | null;
  loginExpiresAt: string | null;
}

type Session = {
  status: ClaudeLoginFlowStatus;
  loginUrl: string | null;
  message: string | null;
  startedAtMs: number;
  lines: string[];
  proc: ChildProcessWithoutNullStreams | null;
  exited: Promise<void>;
};

type SpawnFn = typeof spawn;

const URL_REGEX = /(https:\/\/[^\s]+)/;
const START_TIMEOUT_MS = 20_000;
const VERIFY_TIMEOUT_MS = 45_000;
const SESSION_TTL_MS = 15 * 60 * 1000;
const MAX_CODE_LENGTH = 2000;

let active: Session | null = null;

function bin(): string {
  return process.env.CLAUDE_CLI_BIN?.trim() || "claude";
}

// npm installs `claude` as a .cmd shim on Windows, which needs a shell.
function viaWindowsShell(command: string): boolean {
  if (process.platform !== "win32") return false;
  const lower = command.trim().toLowerCase();
  return lower.endsWith(".cmd") || lower.endsWith(".bat");
}

function stripAnsi(value: string): string {
  // biome-ignore lint/suspicious/noControlCharactersInRegex: ANSI escapes
  return value.replace(/\u001B\[[0-9;?]*[ -/]*[@-~]/g, "");
}

function snapshot(session: Session | null): ClaudeLoginSnapshot {
  if (!session) {
    return { status: "idle", loginUrl: null, message: null, startedAt: null };
  }
  return {
    status: session.status,
    loginUrl: session.status === "waiting_for_code" ? session.loginUrl : null,
    message: session.message,
    startedAt: new Date(session.startedAtMs).toISOString(),
  };
}

function stop(session: Session): void {
  if (session.proc && !session.proc.killed) session.proc.kill("SIGTERM");
  session.proc = null;
}

export function getClaudeLoginSnapshot(): ClaudeLoginSnapshot {
  if (
    active &&
    active.status === "waiting_for_code" &&
    Date.now() - active.startedAtMs > SESSION_TTL_MS
  ) {
    stop(active);
    active.status = "failed";
    active.message = "The sign-in link expired. Start again.";
  }
  return snapshot(active);
}

export function cancelClaudeLogin(): void {
  if (active) stop(active);
  active = null;
}

/** Starts `claude auth login` and returns once it has printed its link. */
export async function startClaudeLogin(
  spawnFn: SpawnFn = spawn,
): Promise<ClaudeLoginSnapshot> {
  cancelClaudeLogin();
  const proc = spawnFn(bin(), ["auth", "login"], {
    stdio: ["pipe", "pipe", "pipe"],
    env: { ...process.env, NO_COLOR: "1", BROWSER: "none" },
    windowsHide: true,
    shell: viaWindowsShell(bin()),
  }) as ChildProcessWithoutNullStreams;

  let resolveExited: () => void = () => undefined;
  const session: Session = {
    status: "waiting_for_code",
    loginUrl: null,
    message: null,
    startedAtMs: Date.now(),
    lines: [],
    proc,
    exited: new Promise<void>((resolve) => {
      resolveExited = resolve;
    }),
  };
  active = session;

  let resolveUrl: () => void = () => undefined;
  const gotUrl = new Promise<void>((resolve) => {
    resolveUrl = resolve;
  });
  const onData = (chunk: Buffer | string) => {
    for (const raw of stripAnsi(String(chunk)).split(/\r?\n/)) {
      const line = raw.trim();
      if (!line) continue;
      session.lines.push(line);
      if (session.lines.length > 40) session.lines.shift();
      const match = line.match(URL_REGEX);
      if (match && !session.loginUrl) {
        session.loginUrl = match[1];
        resolveUrl();
      }
    }
  };
  proc.stdout.on("data", onData);
  proc.stderr.on("data", onData);
  proc.on("error", (error) => {
    session.status = "failed";
    session.message =
      (error as NodeJS.ErrnoException).code === "ENOENT"
        ? "Claude Code is not installed on this server."
        : "Claude Code could not be started.";
    session.proc = null;
    resolveUrl();
    resolveExited();
  });
  proc.on("exit", (code) => {
    session.proc = null;
    const output = session.lines.join(" ");
    if (code === 0 && /login successful|logged in|signed in/i.test(output)) {
      session.status = "completed";
      session.message = "Signed in.";
    } else if (session.status !== "failed") {
      session.status = "failed";
      session.message = /status code 400|invalid|expired/i.test(output)
        ? "Claude did not accept the code. Codes work once and only for the link shown here. Start again and paste the new code."
        : "The sign-in did not finish. Start again.";
    }
    logger.info("Claude CLI sign-in ended", {
      status: session.status,
      exitCode: code,
    });
    resolveUrl();
    resolveExited();
  });

  await Promise.race([
    gotUrl,
    new Promise<void>((resolve) => {
      setTimeout(resolve, START_TIMEOUT_MS).unref?.();
    }),
  ]);
  if (session.status === "waiting_for_code" && !session.loginUrl) {
    stop(session);
    session.status = "failed";
    session.message = "Claude Code did not show a sign-in link. Try again.";
  }
  return snapshot(session);
}

/** Hands the code from Anthropic's page to the waiting CLI. */
export async function submitClaudeLoginCode(
  rawCode: string,
): Promise<ClaudeLoginSnapshot> {
  const session = active;
  const code = rawCode.trim();
  if (!session || session.status !== "waiting_for_code" || !session.proc) {
    return {
      status: "failed",
      loginUrl: null,
      message: "No sign-in is waiting for a code. Start again.",
      startedAt: null,
    };
  }
  if (!code || code.length > MAX_CODE_LENGTH || /\s/.test(code)) {
    return {
      ...snapshot(session),
      message: "That does not look like the code. Copy it again in one piece.",
    };
  }
  session.status = "verifying";
  session.message = null;
  session.proc.stdin.write(`${code}\n`);
  await Promise.race([
    session.exited,
    new Promise<void>((resolve) => {
      setTimeout(resolve, VERIFY_TIMEOUT_MS).unref?.();
    }),
  ]);
  if (session.status === "verifying") {
    stop(session);
    session.status = "failed";
    session.message = "Claude took too long to confirm the code. Start again.";
  }
  return snapshot(session);
}

/** Asks the CLI whether it is signed in. Never returns credentials. */
export async function getClaudeCliAuthState(
  spawnFn: SpawnFn = spawn,
): Promise<ClaudeCliAuthState> {
  const fallback: ClaudeCliAuthState = {
    loggedIn: false,
    authMethod: null,
    loginExpiresAt: null,
  };
  return await new Promise<ClaudeCliAuthState>((resolve) => {
    let output = "";
    let done = false;
    const finish = (state: ClaudeCliAuthState) => {
      if (done) return;
      done = true;
      resolve(state);
    };
    try {
      const proc = spawnFn(bin(), ["auth", "status"], {
        stdio: ["ignore", "pipe", "pipe"],
        env: { ...process.env, NO_COLOR: "1" },
        windowsHide: true,
        shell: viaWindowsShell(bin()),
      });
      const timer = setTimeout(() => {
        proc.kill("SIGTERM");
        finish(fallback);
      }, 10_000);
      proc.stdout?.on("data", (chunk: Buffer | string) => {
        output += String(chunk);
      });
      proc.on("error", () => {
        clearTimeout(timer);
        finish(fallback);
      });
      proc.on("exit", () => {
        clearTimeout(timer);
        try {
          const parsed = JSON.parse(output.slice(output.indexOf("{"))) as {
            loggedIn?: unknown;
            authMethod?: unknown;
            loginExpiresAt?: unknown;
          };
          finish({
            loggedIn: parsed.loggedIn === true,
            authMethod:
              typeof parsed.authMethod === "string" ? parsed.authMethod : null,
            loginExpiresAt:
              typeof parsed.loginExpiresAt === "string"
                ? parsed.loginExpiresAt
                : null,
          });
        } catch {
          finish(fallback);
        }
      });
    } catch {
      finish(fallback);
    }
  });
}
