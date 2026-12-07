import type { CreateJobInput } from "@shared/types/jobs";

export type UnknownRecord = Record<string, unknown>;

export const USER_AGENT =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0 Safari/537.36";

export function asRecord(value: unknown): UnknownRecord | null {
  return value && typeof value === "object" && !Array.isArray(value)
    ? (value as UnknownRecord)
    : null;
}

export function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() ? value.trim() : undefined;
}

export function asNumber(value: unknown): number | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? value
    : undefined;
}

export function asId(value: unknown): string | undefined {
  return typeof value === "number" && Number.isFinite(value)
    ? String(value)
    : asString(value);
}

/** Lowercase ASCII slug, e.g. "Timișoara" -> "timisoara", "supply chain" -> "supply-chain". */
export function toSlug(value: string): string {
  return value
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
}

const BLOCK_TAG = /<\/?(?:p|div|br|h[1-6]|ul|ol|section|article|tr)\b[^>]*>/gi;
const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
};

export function decodeEntities(text: string): string {
  return text.replace(
    /&(#x[0-9a-f]+|#\d+|[a-z]+);/gi,
    (match, entity: string) => {
      if (entity[0] === "#") {
        const code =
          entity[1]?.toLowerCase() === "x"
            ? Number.parseInt(entity.slice(2), 16)
            : Number.parseInt(entity.slice(1), 10);
        return Number.isFinite(code) ? String.fromCodePoint(code) : match;
      }
      return ENTITIES[entity.toLowerCase()] ?? match;
    },
  );
}

/** Converts description HTML into readable plain text. */
export function htmlToText(html: string): string {
  return decodeEntities(
    html
      .replace(/<(script|style)\b[\s\S]*?<\/\1>/gi, "")
      .replace(/<li\b[^>]*>/gi, "\n- ")
      .replace(BLOCK_TAG, "\n")
      .replace(/<[^>]*>/g, ""),
  )
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

const NUXT_WRAPPERS = new Set([
  "ShallowReactive",
  "Reactive",
  "Ref",
  "ShallowRef",
  "EmptyRef",
]);

/**
 * Rebuilds the object graph from a Nuxt 3 `__NUXT_DATA__` payload
 * (devalue's flattened format: an array where numbers point at other slots).
 */
export function unflattenNuxtData(payload: unknown): unknown {
  if (!Array.isArray(payload)) return undefined;
  const memo = new Map<number, unknown>();

  const hydrate = (index: unknown): unknown => {
    if (typeof index !== "number") return index;
    if (index < 0) return undefined;
    if (memo.has(index)) return memo.get(index);
    const value = payload[index];

    if (Array.isArray(value)) {
      const tag = value[0];
      if (typeof tag === "string" && NUXT_WRAPPERS.has(tag)) {
        const inner = hydrate(value[1]);
        memo.set(index, inner);
        return inner;
      }
      if (tag === "Date") {
        memo.set(index, value[1]);
        return value[1];
      }
      if (
        tag === "Set" ||
        tag === "Map" ||
        tag === "null" ||
        tag === "BigInt"
      ) {
        memo.set(index, null);
        return null;
      }
      const out: unknown[] = [];
      memo.set(index, out);
      for (const item of value) out.push(hydrate(item));
      return out;
    }

    if (value && typeof value === "object") {
      const out: UnknownRecord = {};
      memo.set(index, out);
      for (const [key, child] of Object.entries(value)) {
        out[key] = hydrate(child);
      }
      return out;
    }

    memo.set(index, value);
    return value;
  };

  return hydrate(0);
}

export function extractScriptJson(html: string, id: string): unknown {
  const pattern = new RegExp(
    `<script[^>]*id="${id}"[^>]*>([\\s\\S]*?)</script>`,
    "i",
  );
  const match = html.match(pattern);
  if (!match) return undefined;
  try {
    return JSON.parse(match[1]);
  } catch {
    return undefined;
  }
}

export function extractJobPostingLd(html: string): UnknownRecord | null {
  const scripts = html.matchAll(
    /<script[^>]*type="application\/ld\+json"[^>]*>([\s\S]*?)<\/script>/gi,
  );
  for (const [, body] of scripts) {
    let parsed: unknown;
    try {
      parsed = JSON.parse(body);
    } catch {
      continue;
    }
    const candidates = Array.isArray(parsed)
      ? parsed
      : ((asRecord(parsed)?.["@graph"] as unknown[] | undefined) ?? [parsed]);
    for (const candidate of candidates) {
      const record = asRecord(candidate);
      if (record?.["@type"] === "JobPosting") return record;
    }
  }
  return null;
}

export async function fetchText(
  url: string,
  options: {
    fetchImpl?: typeof fetch;
    timeoutMs?: number;
    accept?: string;
  } = {},
): Promise<{ status: number; url: string; text: string }> {
  const response = await (options.fetchImpl ?? fetch)(url, {
    headers: {
      Accept: options.accept ?? "text/html,application/xhtml+xml",
      "Accept-Language": "ro-RO,ro;q=0.9,en;q=0.8",
      "User-Agent": USER_AGENT,
    },
    redirect: "follow",
    signal: AbortSignal.timeout(options.timeoutMs ?? 20_000),
  });
  return {
    status: response.status,
    url: response.url || url,
    text: await response.text(),
  };
}

export type WorkplaceType = "remote" | "hybrid" | "onsite";

export function matchesWorkplaceTypes(
  job: CreateJobInput,
  workplaceTypes: WorkplaceType[] | undefined,
): boolean {
  if (!workplaceTypes?.length) return true;
  const type = job.workFromHomeType as WorkplaceType | undefined;
  return !type || workplaceTypes.includes(type);
}

/** Small politeness delay between requests to the same site. */
export function pause(ms: number): Promise<void> {
  return ms > 0
    ? new Promise((resolve) => setTimeout(resolve, ms))
    : Promise.resolve();
}
