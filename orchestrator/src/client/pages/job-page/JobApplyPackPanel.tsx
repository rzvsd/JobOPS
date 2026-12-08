import type { ApplyPack, Job } from "@shared/types.js";
import { useMutation } from "@tanstack/react-query";
import { Copy, ExternalLink, FileText, RefreshCw, Send } from "lucide-react";
import type React from "react";
import { useState } from "react";
import { toast } from "sonner";
import * as api from "@/client/api";
import { showErrorToast } from "@/client/lib/error-toast";
import { Button } from "@/components/ui/button";

type JobApplyPackPanelProps = {
  job: Job;
  onViewPdf: () => void;
};

async function copyText(text: string, label: string) {
  try {
    await navigator.clipboard.writeText(text);
    toast.success(`${label} copied`);
  } catch {
    toast.error("Could not copy to clipboard");
  }
}

const CopyBlock: React.FC<{ title: string; text: string }> = ({
  title,
  text,
}) => (
  <div className="space-y-2 rounded-md border border-border/60 p-3">
    <div className="flex items-center justify-between gap-2">
      <h3 className="text-sm font-medium">{title}</h3>
      <Button
        size="sm"
        variant="ghost"
        onClick={() => void copyText(text, title)}
        aria-label={`Copy ${title}`}
      >
        <Copy className="mr-1 h-4 w-4" />
        Copy
      </Button>
    </div>
    <p className="whitespace-pre-wrap text-sm text-muted-foreground">{text}</p>
  </div>
);

export const JobApplyPackPanel: React.FC<JobApplyPackPanelProps> = ({
  job,
  onViewPdf,
}) => {
  const [pack, setPack] = useState<ApplyPack | null>(null);
  const generate = useMutation({
    mutationFn: () => api.generateApplyPack(job.id),
    onSuccess: (data) => {
      setPack(data);
      toast.success("Apply pack ready. A copy is saved in Notes.");
    },
    onError: (error) => showErrorToast(error, "Could not create apply pack"),
  });

  const applicationUrl =
    pack?.applicationUrl || job.applicationLink || job.jobUrl;

  return (
    <div className="space-y-4">
      <div className="rounded-md border border-border/60 p-4">
        <h2 className="text-base font-semibold">Apply pack</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Everything you need to apply on the company's own site: a cover
          letter, answers to common questions and your tailored CV. You check it
          and press Submit yourself.
        </p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button
            onClick={() => generate.mutate()}
            disabled={generate.isPending || !job.jobDescription}
          >
            {pack ? (
              <RefreshCw className="mr-1 h-4 w-4" />
            ) : (
              <Send className="mr-1 h-4 w-4" />
            )}
            {generate.isPending
              ? "Writing..."
              : pack
                ? "Rewrite"
                : "Create apply pack"}
          </Button>
          <Button variant="outline" onClick={onViewPdf} disabled={!job.pdfPath}>
            <FileText className="mr-1 h-4 w-4" />
            {job.pdfPath ? "Open tailored CV" : "No tailored CV yet"}
          </Button>
          {applicationUrl && (
            <Button variant="outline" asChild>
              <a
                href={applicationUrl}
                target="_blank"
                rel="noopener noreferrer"
              >
                <ExternalLink className="mr-1 h-4 w-4" />
                Open application page
              </a>
            </Button>
          )}
        </div>
        {!job.jobDescription && (
          <p className="mt-2 text-sm text-muted-foreground">
            Add the job description first (Documents tab).
          </p>
        )}
      </div>

      {pack && (
        <>
          <CopyBlock title="Cover letter" text={pack.coverLetter} />
          <CopyBlock title="Short intro" text={pack.shortIntro} />
          {pack.answers.map((item) => (
            <CopyBlock
              key={item.question}
              title={item.question}
              text={item.answer}
            />
          ))}
          <div className="rounded-md border border-amber-500/40 p-3">
            <h3 className="text-sm font-medium">Fill these in yourself</h3>
            <ul className="mt-1 list-disc pl-5 text-sm text-muted-foreground">
              {pack.checkYourself.map((item) => (
                <li key={item}>{item}</li>
              ))}
            </ul>
          </div>
        </>
      )}
    </div>
  );
};
