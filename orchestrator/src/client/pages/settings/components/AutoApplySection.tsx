import * as api from "@client/api";
import { invalidateSettingsData } from "@client/hooks/queries/invalidate";
import { showErrorToast } from "@client/lib/error-toast";
import { queryKeys } from "@client/lib/queryKeys";
import { normalizeApplicantFacts } from "@shared/auto-apply.js";
import {
  type ApplicantFacts,
  type AppSettings,
  AUTO_APPLY_MAX_DAILY_CAP,
  EMPTY_APPLICANT_FACTS,
} from "@shared/types.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import type React from "react";
import { useEffect, useState } from "react";
import { toast } from "sonner";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";

type AutoApplySectionProps = {
  settings: AppSettings | null | undefined;
};

const FACT_FIELDS: Array<{
  key: Exclude<keyof ApplicantFacts, "otherFacts">;
  label: string;
  placeholder: string;
}> = [
  { key: "phone", label: "Phone", placeholder: "+40 7xx xxx xxx" },
  { key: "city", label: "City", placeholder: "Timisoara" },
  { key: "country", label: "Country", placeholder: "Romania" },
  {
    key: "linkedinUrl",
    label: "LinkedIn URL",
    placeholder: "https://www.linkedin.com/in/...",
  },
  { key: "websiteUrl", label: "Website or portfolio", placeholder: "" },
  {
    key: "salaryExpectation",
    label: "Salary expectation",
    placeholder: "e.g. 60,000 EUR gross per year, negotiable",
  },
  {
    key: "noticePeriod",
    label: "Notice period / start date",
    placeholder: "e.g. 20 working days",
  },
  {
    key: "workAuthorization",
    label: "Right to work",
    placeholder: "e.g. EU citizen (Romania), may work anywhere in the EU",
  },
  {
    key: "needsSponsorship",
    label: "Visa sponsorship needed?",
    placeholder: "e.g. No in the EU; yes in the UK and US",
  },
  {
    key: "willingToRelocate",
    label: "Relocation",
    placeholder: "e.g. Yes within the EU; remote preferred",
  },
  {
    key: "yearsOfExperience",
    label: "Years of experience",
    placeholder: "e.g. 9",
  },
  {
    key: "languages",
    label: "Languages",
    placeholder: "e.g. Romanian native, English C1",
  },
];

export const AutoApplySection: React.FC<AutoApplySectionProps> = ({
  settings,
}) => {
  const queryClient = useQueryClient();
  const [enabled, setEnabled] = useState(false);
  const [dailyCap, setDailyCap] = useState(10);
  const [minScore, setMinScore] = useState(70);
  const [facts, setFacts] = useState<ApplicantFacts>({
    ...EMPTY_APPLICANT_FACTS,
  });

  useEffect(() => {
    if (!settings) return;
    setEnabled(settings.autoApplyEnabled?.value ?? false);
    setDailyCap(settings.autoApplyDailyCap?.value ?? 10);
    setMinScore(settings.autoApplyMinScore?.value ?? 70);
    setFacts(normalizeApplicantFacts(settings.applicantFacts?.value));
  }, [settings]);

  const save = useMutation({
    mutationFn: () =>
      api.updateSettings({
        autoApplyEnabled: enabled,
        autoApplyDailyCap: Math.min(
          AUTO_APPLY_MAX_DAILY_CAP,
          Math.max(1, Math.round(dailyCap) || 1),
        ),
        autoApplyMinScore: Math.min(
          100,
          Math.max(0, Math.round(minScore) || 0),
        ),
        applicantFacts: normalizeApplicantFacts(facts),
      }),
    onSuccess: async () => {
      await invalidateSettingsData(queryClient);
      await queryClient.invalidateQueries({
        queryKey: queryKeys.autoApply.all,
      });
      toast.success("Auto-apply settings saved");
    },
    onError: (error) => showErrorToast(error, "Could not save auto-apply"),
  });

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <label
          htmlFor="auto-apply-enabled"
          className="flex items-start gap-2 rounded-md border border-border/60 p-3 text-sm"
        >
          <Checkbox
            id="auto-apply-enabled"
            checked={enabled}
            onCheckedChange={(value) => setEnabled(value === true)}
          />
          <span>
            <span className="font-medium">
              Let the bot submit applications by itself
            </span>
            <span className="block text-xs text-muted-foreground">
              After each daily run it fills and submits the company's own form
              on Greenhouse, Lever, Ashby and Workable, with the tailored CV. It
              never uses LinkedIn Easy Apply, never solves CAPTCHAs, and ticks
              only the privacy consent a form requires. Everything it cannot do
              lands in Applications, under "Needs you".
            </span>
          </span>
        </label>
        <div className="grid gap-3 sm:grid-cols-2">
          <label htmlFor="auto-apply-cap" className="grid gap-1 text-sm">
            <span className="font-medium">Applications per day, at most</span>
            <Input
              id="auto-apply-cap"
              type="number"
              min={1}
              max={AUTO_APPLY_MAX_DAILY_CAP}
              value={dailyCap}
              onChange={(event) => setDailyCap(Number(event.target.value))}
            />
          </label>
          <label htmlFor="auto-apply-score" className="grid gap-1 text-sm">
            <span className="font-medium">
              Only jobs with a match of at least
            </span>
            <Input
              id="auto-apply-score"
              type="number"
              min={0}
              max={100}
              value={minScore}
              onChange={(event) => setMinScore(Number(event.target.value))}
            />
          </label>
        </div>
      </section>

      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Your facts</h3>
          <p className="text-sm text-muted-foreground">
            Forms ask things your CV does not say. The bot answers them only
            from what you write here, and hands the job to you when a required
            question is not covered. Name and email come from your resume.
          </p>
        </div>
        <div className="grid gap-3 sm:grid-cols-2">
          {FACT_FIELDS.map((field) => (
            <label
              key={field.key}
              htmlFor={`fact-${field.key}`}
              className="grid gap-1 text-sm"
            >
              <span className="font-medium">{field.label}</span>
              <Input
                id={`fact-${field.key}`}
                value={facts[field.key]}
                placeholder={field.placeholder}
                maxLength={300}
                onChange={(event) =>
                  setFacts((current) => ({
                    ...current,
                    [field.key]: event.target.value,
                  }))
                }
              />
            </label>
          ))}
        </div>
        <label htmlFor="fact-otherFacts" className="grid gap-1 text-sm">
          <span className="font-medium">Anything else the bot may state</span>
          <Textarea
            id="fact-otherFacts"
            rows={5}
            maxLength={3000}
            value={facts.otherFacts}
            placeholder="One fact per line, e.g. 'I have a category B driving licence.' 'I have never worked for a competitor under a non-compete.' 'Highest degree: MSc, Politehnica Timisoara, 2014.'"
            onChange={(event) =>
              setFacts((current) => ({
                ...current,
                otherFacts: event.target.value,
              }))
            }
          />
        </label>
      </section>

      <Button
        type="button"
        onClick={() => save.mutate()}
        disabled={save.isPending || !settings}
      >
        {save.isPending ? "Saving..." : "Save auto-apply"}
      </Button>
    </div>
  );
};
