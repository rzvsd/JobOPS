import * as api from "@client/api";
import { invalidateSettingsData } from "@client/hooks/queries/invalidate";
import { showErrorToast } from "@client/lib/error-toast";
import {
  formatCountryLabel,
  normalizeCountryKey,
  SUPPORTED_COUNTRY_KEYS,
} from "@shared/location-support.js";
import {
  AUTO_RUN_TIME_ZONE,
  COUNTRY_GROUPS,
  MAX_EXTRA_COUNTRIES,
  normalizeExtraCountries,
} from "@shared/search-reach.js";
import type { AppSettings } from "@shared/types.js";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { X } from "lucide-react";
import type React from "react";
import { useEffect, useMemo, useState } from "react";
import { toast } from "sonner";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";

type SearchReachSectionProps = {
  settings: AppSettings | null | undefined;
};

const HOURS = Array.from({ length: 24 }, (_, hour) => hour);
const groupKeys = (countries: readonly string[]) =>
  countries.map((country) => normalizeCountryKey(country));

export const SearchReachSection: React.FC<SearchReachSectionProps> = ({
  settings,
}) => {
  const queryClient = useQueryClient();
  const primaryCountry = settings?.jobspyCountryIndeed?.value ?? "";
  const [countries, setCountries] = useState<string[]>([]);
  const [hour, setHour] = useState<number | null>(null);
  const [toAdd, setToAdd] = useState("");

  useEffect(() => {
    setCountries(
      normalizeExtraCountries(
        settings?.extraCountries?.value ?? [],
        primaryCountry,
      ),
    );
    setHour(settings?.autoRunHour?.value ?? null);
  }, [settings, primaryCountry]);

  const save = useMutation({
    mutationFn: () =>
      api.updateSettings({
        extraCountries: normalizeExtraCountries(countries, primaryCountry),
        autoRunHour: hour,
      }),
    onSuccess: async () => {
      await invalidateSettingsData(queryClient);
      toast.success("Search reach saved");
    },
    onError: (error) => showErrorToast(error, "Could not save search reach"),
  });

  const selected = useMemo(() => new Set(countries), [countries]);
  const addOptions = useMemo(
    () =>
      Array.from(new Set(SUPPORTED_COUNTRY_KEYS.map(normalizeCountryKey)))
        .filter(
          (key) =>
            key &&
            key !== "usa/ca" &&
            !selected.has(key) &&
            key !== normalizeCountryKey(primaryCountry),
        )
        .sort(),
    [selected, primaryCountry],
  );

  const toggleGroup = (keys: string[], on: boolean) => {
    setCountries((current) =>
      on
        ? normalizeExtraCountries([...current, ...keys], primaryCountry)
        : current.filter((country) => !keys.includes(country)),
    );
  };

  return (
    <div className="space-y-6">
      <section className="space-y-3">
        <div>
          <h3 className="text-sm font-semibold">Countries searched</h3>
          <p className="text-sm text-muted-foreground">
            Every run searches your main country (
            {primaryCountry ? formatCountryLabel(primaryCountry) : "not set"})
            and then each country below. Remote worldwide only collects remote
            jobs.
          </p>
        </div>
        <div className="grid gap-2 sm:grid-cols-2">
          {COUNTRY_GROUPS.map((group) => {
            const keys = groupKeys(group.countries);
            const checked = keys.every((key) => selected.has(key));
            return (
              <label
                key={group.id}
                htmlFor={`reach-group-${group.id}`}
                className="flex items-start gap-2 rounded-md border border-border/60 p-3 text-sm"
              >
                <Checkbox
                  id={`reach-group-${group.id}`}
                  checked={checked}
                  onCheckedChange={(value) => toggleGroup(keys, value === true)}
                  aria-label={group.label}
                />
                <span>
                  <span className="font-medium">{group.label}</span>
                  <span className="block text-xs text-muted-foreground">
                    {keys.map(formatCountryLabel).join(", ")}
                  </span>
                </span>
              </label>
            );
          })}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <select
            className="h-9 rounded-md border border-input bg-background px-2 text-sm"
            value={toAdd}
            onChange={(event) => setToAdd(event.target.value)}
            aria-label="Add a country"
          >
            <option value="">Add one country...</option>
            {addOptions.map((key) => (
              <option key={key} value={key}>
                {formatCountryLabel(key)}
              </option>
            ))}
          </select>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={!toAdd || countries.length >= MAX_EXTRA_COUNTRIES}
            onClick={() => {
              toggleGroup([toAdd], true);
              setToAdd("");
            }}
          >
            Add
          </Button>
        </div>
        <div className="flex flex-wrap gap-1.5">
          {countries.length === 0 ? (
            <span className="text-sm text-muted-foreground">
              No extra countries yet.
            </span>
          ) : (
            countries.map((country) => (
              <Badge key={country} variant="secondary" className="gap-1">
                {formatCountryLabel(country)}
                <button
                  type="button"
                  aria-label={`Remove ${formatCountryLabel(country)}`}
                  onClick={() => toggleGroup([country], false)}
                >
                  <X className="h-3 w-3" />
                </button>
              </Badge>
            ))
          )}
        </div>
        <p className="text-xs text-muted-foreground">
          Each country adds time to a run. {countries.length} of{" "}
          {MAX_EXTRA_COUNTRIES} used.
        </p>
      </section>

      <section className="space-y-2">
        <h3 className="text-sm font-semibold">Daily automatic run</h3>
        <p className="text-sm text-muted-foreground">
          Runs the search, scoring and tailoring once a day without pressing
          Run. Time is {AUTO_RUN_TIME_ZONE.replace("_", " ")} time.
        </p>
        <select
          className="h-9 rounded-md border border-input bg-background px-2 text-sm"
          value={hour == null ? "" : String(hour)}
          onChange={(event) =>
            setHour(
              event.target.value === ""
                ? null
                : Number.parseInt(event.target.value, 10),
            )
          }
          aria-label="Daily run time"
        >
          <option value="">Off</option>
          {HOURS.map((value) => (
            <option key={value} value={String(value)}>
              {`${String(value).padStart(2, "0")}:00`}
            </option>
          ))}
        </select>
      </section>

      <Button
        type="button"
        onClick={() => save.mutate()}
        disabled={save.isPending || !settings}
      >
        {save.isPending ? "Saving..." : "Save search reach"}
      </Button>
    </div>
  );
};
