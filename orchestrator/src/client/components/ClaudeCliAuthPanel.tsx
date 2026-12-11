import * as api from "@client/api";
import { CheckCircle2, ExternalLink, Loader2 } from "lucide-react";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";

type ClaudeCliAuthStatus = api.ClaudeCliAuthStatusResponse;
type ClaudeCliAuthApi = {
  getStatus: () => Promise<ClaudeCliAuthStatus>;
  start: () => Promise<ClaudeCliAuthStatus>;
  submitCode: (code: string) => Promise<ClaudeCliAuthStatus>;
};

type ClaudeCliAuthPanelProps = {
  authApi?: ClaudeCliAuthApi;
  isBusy: boolean;
};

const defaultAuthApi: ClaudeCliAuthApi = {
  getStatus: () => api.getClaudeCliAuthStatus(),
  start: () => api.startClaudeCliAuth(),
  submitCode: (code) => api.submitClaudeCliAuthCode(code),
};

function errorMessage(error: unknown, fallback: string): string {
  return error instanceof Error ? error.message : fallback;
}

/**
 * Signs the server's Claude Code CLI in from the browser. The sign-in itself
 * happens on Claude's own page; JobOps only shows the link the CLI printed
 * and passes the code back to the CLI.
 */
export const ClaudeCliAuthPanel: React.FC<ClaudeCliAuthPanelProps> = ({
  authApi = defaultAuthApi,
  isBusy,
}) => {
  const [status, setStatus] = useState<ClaudeCliAuthStatus | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const [pending, setPending] = useState<"start" | "code" | null>(null);
  const [code, setCode] = useState("");
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    authApi
      .getStatus()
      .then((next) => {
        if (!cancelled) setStatus(next);
      })
      .catch(() => {
        if (!cancelled) setUnavailable(true);
      });
    return () => {
      cancelled = true;
    };
  }, [authApi]);

  const run = useCallback(
    async (
      kind: "start" | "code",
      action: () => Promise<ClaudeCliAuthStatus>,
      fallback: string,
    ) => {
      setPending(kind);
      setError(null);
      try {
        setStatus(await action());
        if (kind === "code") setCode("");
      } catch (caught) {
        setError(errorMessage(caught, fallback));
      } finally {
        setPending(null);
      }
    },
    [],
  );

  if (unavailable || !status) return null;

  const start = () =>
    void run("start", authApi.start, "Could not start the Claude sign-in.");
  const submit = () =>
    void run(
      "code",
      () => authApi.submitCode(code.trim()),
      "Could not send the code.",
    );

  const waiting =
    status.flow.status === "waiting_for_code" && Boolean(status.flow.loginUrl);

  if (status.loggedIn && !waiting) {
    return (
      <div className="space-y-3 rounded-md border border-border bg-card p-3">
        <div className="flex items-center justify-between gap-2">
          <div className="text-xs font-medium">Claude Sign-In</div>
          <Badge
            className="gap-1 border-emerald-700 bg-emerald-700 text-white dark:border-emerald-300 dark:bg-emerald-300 dark:text-emerald-950"
            variant="outline"
          >
            <CheckCircle2 className="h-3.5 w-3.5" />
            Signed in
          </Badge>
        </div>
        <div className="flex items-center justify-between gap-3 rounded-md border border-emerald-300/60 bg-emerald-500/10 px-3 py-2">
          <p className="text-sm text-foreground">
            Claude Code on this server is signed in.
          </p>
          <button
            type="button"
            className="text-xs font-medium underline-offset-2 hover:underline disabled:cursor-not-allowed disabled:opacity-60"
            onClick={start}
            disabled={isBusy || pending !== null}
          >
            Sign in again
          </button>
        </div>
        {error ? <p className="text-xs text-destructive">{error}</p> : null}
      </div>
    );
  }

  return (
    <div className="space-y-3 rounded-md border border-border bg-card p-3">
      <div className="text-xs font-medium">Claude Sign-In</div>
      <p className="text-sm text-muted-foreground">
        Sign in with your Claude plan. You sign in on Claude's own page, then
        paste the code it shows you here. JobOps never sees your password.
      </p>

      {waiting ? (
        <div className="space-y-3 rounded-lg border border-border bg-card p-3">
          <div className="space-y-1 text-xs text-muted-foreground">
            <p>1. Open the Claude page and approve the sign-in.</p>
            <p>2. Copy the code that page shows and paste it below.</p>
          </div>
          <Button type="button" size="sm" variant="outline" asChild>
            <a
              href={status.flow.loginUrl ?? "#"}
              target="_blank"
              rel="noopener noreferrer"
            >
              <ExternalLink className="h-3.5 w-3.5" />
              Open Claude sign-in page
            </a>
          </Button>
          <div className="flex flex-wrap items-center gap-2">
            <Input
              aria-label="Code from the Claude page"
              className="max-w-sm font-mono"
              placeholder="Paste the code here"
              autoComplete="off"
              value={code}
              onChange={(event) => setCode(event.target.value)}
              disabled={isBusy || pending !== null}
            />
            <Button
              type="button"
              size="sm"
              onClick={submit}
              disabled={isBusy || pending !== null || !code.trim()}
            >
              {pending === "code" ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  Checking...
                </>
              ) : (
                "Finish sign-in"
              )}
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-2">
        <Button
          type="button"
          size="sm"
          variant={waiting ? "outline" : "default"}
          onClick={start}
          disabled={isBusy || pending !== null}
        >
          {pending === "start"
            ? "Starting..."
            : waiting
              ? "Get a new link"
              : "Start sign-in"}
        </Button>
      </div>

      {error ? <p className="text-xs text-destructive">{error}</p> : null}
      {!error && status.flow.message ? (
        <p
          className={
            status.flow.status === "failed"
              ? "text-xs text-destructive"
              : "text-xs text-muted-foreground"
          }
        >
          {status.flow.message}
        </p>
      ) : null}
    </div>
  );
};
