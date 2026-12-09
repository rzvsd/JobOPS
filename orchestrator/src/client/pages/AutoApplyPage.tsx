import type { AutoApplyListItem, AutoApplyRecord } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import {
  Bot,
  ExternalLink,
  FlaskConical,
  Image as ImageIcon,
  Loader2,
  Play,
} from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useQueryErrorToast } from "@/client/hooks/useQueryErrorToast";
import { showErrorToast } from "@/client/lib/error-toast";
import { queryKeys } from "@/client/lib/queryKeys";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import * as api from "../api";
import { EmptyState, PageHeader, PageMain } from "../components";

type TabId = "needs-you" | "applied";

const ATS_LABELS: Record<string, string> = {
  greenhouse: "Greenhouse",
  lever: "Lever",
  ashby: "Ashby",
  workable: "Workable",
};

function formatDate(iso: string | null | undefined): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime())
    ? ""
    : date.toLocaleDateString(undefined, {
        day: "numeric",
        month: "short",
        year: "numeric",
      });
}

async function openScreenshot(jobId: string): Promise<void> {
  const blob = await api.getAutoApplyScreenshot(jobId);
  const url = URL.createObjectURL(blob);
  window.open(url, "_blank", "noopener");
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

const AnswersList: React.FC<{ record: AutoApplyRecord }> = ({ record }) =>
  record.answers.length === 0 ? null : (
    <details className="mt-3 text-sm">
      <summary className="cursor-pointer text-muted-foreground">
        What the bot answered ({record.answers.length})
      </summary>
      <dl className="mt-2 grid gap-2">
        {record.answers.map((item) => (
          <div key={item.question}>
            <dt className="font-medium">{item.question}</dt>
            <dd className="whitespace-pre-wrap text-muted-foreground">
              {item.answer ?? "No answer (not in your facts)"}
            </dd>
          </div>
        ))}
      </dl>
    </details>
  );

const Row: React.FC<{ item: AutoApplyListItem; tab: TabId }> = ({
  item,
  tab,
}) => {
  const queryClient = useQueryClient();
  const [testResult, setTestResult] = useState<AutoApplyRecord | null>(null);
  const record = testResult ?? item.record;

  const testMutation = useMutation({
    mutationFn: () => api.testAutoApply(item.jobId),
    onSuccess: (result) => {
      setTestResult(result);
      toast.success(
        result.outcome === "dry_run"
          ? "Form filled, not submitted. Open the screenshot to check it."
          : "The bot could not fill this form. See the reason.",
      );
      void queryClient.invalidateQueries({ queryKey: queryKeys.autoApply.all });
    },
    onError: (error) => showErrorToast(error, "Test failed"),
  });
  const screenshotMutation = useMutation({
    mutationFn: () => openScreenshot(item.jobId),
    onError: (error) => showErrorToast(error, "Could not open the screenshot"),
  });

  return (
    <li className="rounded-xl border border-border/60 bg-card/40 p-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <Link
            to={`/job/${item.jobId}`}
            className="font-medium hover:underline"
          >
            {item.title}
          </Link>
          <div className="text-sm text-muted-foreground">
            {item.employer}
            {item.location ? ` · ${item.location}` : ""}
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {item.suitabilityScore != null && (
            <Badge variant="outline">Match {item.suitabilityScore}</Badge>
          )}
          {record?.ats && (
            <Badge variant="secondary">{ATS_LABELS[record.ats]}</Badge>
          )}
          {tab === "applied" && (
            <Badge>Applied {formatDate(record?.attemptedAt)}</Badge>
          )}
        </div>
      </div>

      {tab === "needs-you" && (
        <p className="mt-2 text-sm">
          {record?.reason ??
            "Waiting for the bot's next run. You can also apply yourself now."}
        </p>
      )}

      <div className="mt-3 flex flex-wrap gap-2">
        {tab === "needs-you" && (
          <>
            <Button asChild size="sm">
              <a href={item.applicationUrl} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1 h-4 w-4" />
                Open the form
              </a>
            </Button>
            <Button asChild size="sm" variant="outline">
              <Link to={`/job/${item.jobId}`}>CV and apply pack</Link>
            </Button>
            {(record?.ats || !record) && (
              <Button
                size="sm"
                variant="ghost"
                onClick={() => testMutation.mutate()}
                disabled={testMutation.isPending}
                title="Fills the form and takes a picture, without submitting"
              >
                {testMutation.isPending ? (
                  <Loader2 className="mr-1 h-4 w-4 animate-spin" />
                ) : (
                  <FlaskConical className="mr-1 h-4 w-4" />
                )}
                Test fill
              </Button>
            )}
          </>
        )}
        {record?.hasScreenshot && (
          <Button
            size="sm"
            variant="outline"
            onClick={() => screenshotMutation.mutate()}
            disabled={screenshotMutation.isPending}
          >
            <ImageIcon className="mr-1 h-4 w-4" />
            {tab === "applied" ? "Proof screenshot" : "Screenshot"}
          </Button>
        )}
      </div>
      {record && <AnswersList record={record} />}
    </li>
  );
};

export const AutoApplyPage: React.FC = () => {
  const queryClient = useQueryClient();
  const [tab, setTab] = useState<TabId>("needs-you");
  const overviewQuery = useQuery({
    queryKey: queryKeys.autoApply.overview(),
    queryFn: () => api.getAutoApplyOverview(),
    refetchInterval: (query) => (query.state.data?.running ? 5000 : false),
  });
  useQueryErrorToast(overviewQuery.error, "Failed to load applications");
  const overview = overviewQuery.data;

  const runMutation = useMutation({
    mutationFn: () => api.startAutoApplyRun(),
    onSuccess: () => {
      toast.success("The bot is applying. This page updates as it goes.");
      void queryClient.invalidateQueries({ queryKey: queryKeys.autoApply.all });
    },
    onError: (error) => showErrorToast(error, "Could not start"),
  });

  const items =
    tab === "applied"
      ? (overview?.appliedByBot ?? [])
      : (overview?.needsYou ?? []);

  return (
    <>
      <PageHeader
        icon={Bot}
        title="Applications"
        subtitle="What the bot applied to, and what is waiting for you"
        actions={
          overview?.enabled ? (
            <Button
              size="sm"
              onClick={() => runMutation.mutate()}
              disabled={runMutation.isPending || overview.running}
            >
              {overview.running ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <Play className="mr-1 h-4 w-4" />
              )}
              {overview.running ? "Applying..." : "Apply now"}
            </Button>
          ) : null
        }
      />
      <PageMain>
        {overview && (
          <p className="mb-4 text-sm text-muted-foreground">
            {overview.enabled ? (
              <>
                Auto-apply is on: up to {overview.dailyCap} a day, match{" "}
                {overview.minScore} or higher. Sent today:{" "}
                {overview.submittedToday}.
              </>
            ) : (
              <>
                Auto-apply is off, so every job waits for you.{" "}
                <Link to="/settings" className="underline">
                  Switch it on in Settings
                </Link>
                .
              </>
            )}
          </p>
        )}
        <div className="mb-4 flex gap-2" role="tablist">
          <Button
            role="tab"
            aria-selected={tab === "needs-you"}
            size="sm"
            variant={tab === "needs-you" ? "default" : "outline"}
            onClick={() => setTab("needs-you")}
          >
            Needs you ({overview?.needsYou.length ?? 0})
          </Button>
          <Button
            role="tab"
            aria-selected={tab === "applied"}
            size="sm"
            variant={tab === "applied" ? "default" : "outline"}
            onClick={() => setTab("applied")}
          >
            Applied by bot ({overview?.appliedByBot.length ?? 0})
          </Button>
        </div>
        {overviewQuery.isLoading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={Bot}
            title={
              tab === "applied"
                ? "The bot has not applied anywhere yet"
                : "Nothing is waiting for you"
            }
            description={
              tab === "applied"
                ? "Jobs appear here after the bot submits the company's form and sees the confirmation."
                : "Jobs with a tailored CV that the bot could not apply to appear here."
            }
          />
        ) : (
          <ul className="grid gap-3">
            {items.map((item) => (
              <Row key={item.jobId} item={item} tab={tab} />
            ))}
          </ul>
        )}
      </PageMain>
    </>
  );
};
