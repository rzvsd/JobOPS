import type { FollowUpCandidate, FollowUpDraft } from "@shared/types";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Check, ExternalLink, Loader2, MailCheck, PenLine } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { Link } from "react-router-dom";
import { toast } from "sonner";
import { useQueryErrorToast } from "@/client/hooks/useQueryErrorToast";
import { showErrorToast } from "@/client/lib/error-toast";
import { queryKeys } from "@/client/lib/queryKeys";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import * as api from "../api";
import { EmptyState, PageHeader, PageMain } from "../components";

function buildGmailUrl(draft: { to: string; subject: string; body: string }) {
  const url = new URL("https://mail.google.com/mail/");
  url.searchParams.set("view", "cm");
  url.searchParams.set("fs", "1");
  if (draft.to.trim()) url.searchParams.set("to", draft.to.trim());
  url.searchParams.set("su", draft.subject);
  url.searchParams.set("body", draft.body);
  return url.toString();
}

const FollowUpRow: React.FC<{ item: FollowUpCandidate }> = ({ item }) => {
  const queryClient = useQueryClient();
  const [draft, setDraft] = useState<{
    to: string;
    subject: string;
    body: string;
  } | null>(null);

  const draftMutation = useMutation({
    mutationFn: () => api.draftFollowUp(item.jobId),
    onSuccess: (result: FollowUpDraft) =>
      setDraft({
        to: result.to ?? "",
        subject: result.subject,
        body: result.body,
      }),
    onError: (error) =>
      showErrorToast(error, "Could not write the follow-up email"),
  });

  const sentMutation = useMutation({
    mutationFn: () => api.markFollowUpSent(item.jobId),
    onSuccess: () => {
      toast.success("Marked as followed up");
      void queryClient.invalidateQueries({ queryKey: queryKeys.followUps.all });
    },
    onError: (error) => showErrorToast(error, "Could not save"),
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
          <div className="text-sm text-muted-foreground">{item.employer}</div>
        </div>
        <div className="flex items-center gap-2">
          <Badge variant="outline">
            Applied {item.daysSinceApplied} days ago
          </Badge>
          {!draft && (
            <Button
              size="sm"
              onClick={() => draftMutation.mutate()}
              disabled={draftMutation.isPending}
            >
              {draftMutation.isPending ? (
                <Loader2 className="mr-1 h-4 w-4 animate-spin" />
              ) : (
                <PenLine className="mr-1 h-4 w-4" />
              )}
              Write follow-up
            </Button>
          )}
        </div>
      </div>

      {draft && (
        <div className="mt-4 grid gap-3">
          <Input
            aria-label="To"
            placeholder="Recipient email (not found on the listing)"
            value={draft.to}
            onChange={(event) => setDraft({ ...draft, to: event.target.value })}
          />
          <Input
            aria-label="Subject"
            value={draft.subject}
            onChange={(event) =>
              setDraft({ ...draft, subject: event.target.value })
            }
          />
          <Textarea
            aria-label="Email body"
            rows={9}
            value={draft.body}
            onChange={(event) =>
              setDraft({ ...draft, body: event.target.value })
            }
          />
          <div className="flex flex-wrap gap-2">
            <Button asChild size="sm">
              <a href={buildGmailUrl(draft)} target="_blank" rel="noreferrer">
                <ExternalLink className="mr-1 h-4 w-4" />
                Open in Gmail
              </a>
            </Button>
            <Button
              size="sm"
              variant="outline"
              onClick={() => sentMutation.mutate()}
              disabled={sentMutation.isPending}
            >
              <Check className="mr-1 h-4 w-4" />I sent it
            </Button>
            <Button
              size="sm"
              variant="ghost"
              onClick={() => draftMutation.mutate()}
              disabled={draftMutation.isPending}
            >
              Rewrite
            </Button>
          </div>
          <p className="text-xs text-muted-foreground">
            Nothing is sent from JobOps. Gmail opens with this email filled in,
            and you press Send there.
          </p>
        </div>
      )}
    </li>
  );
};

export const FollowUpsPage: React.FC = () => {
  const dueQuery = useQuery({
    queryKey: queryKeys.followUps.due(),
    queryFn: () => api.getDueFollowUps(),
  });
  useQueryErrorToast(dueQuery.error, "Failed to load follow-ups");
  const items = dueQuery.data?.items ?? [];

  return (
    <>
      <PageHeader
        icon={MailCheck}
        title="Follow-ups"
        subtitle="Applications with no reply after 7 days"
      />
      <PageMain>
        {dueQuery.isLoading ? (
          <div className="flex justify-center p-8">
            <Loader2 className="h-5 w-5 animate-spin" />
          </div>
        ) : items.length === 0 ? (
          <EmptyState
            icon={MailCheck}
            title="Nothing to follow up"
            description="Jobs show up here 7 days after you apply, if there's been no reply."
          />
        ) : (
          <ul className="grid gap-3">
            {items.map((item) => (
              <FollowUpRow key={item.jobId} item={item} />
            ))}
          </ul>
        )}
      </PageMain>
    </>
  );
};
