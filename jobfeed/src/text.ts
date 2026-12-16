const ENTITIES: Record<string, string> = {
  amp: "&",
  lt: "<",
  gt: ">",
  quot: '"',
  apos: "'",
  nbsp: " ",
  "#39": "'",
};

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, code: string) => {
    const lower = code.toLowerCase();
    if (lower.startsWith("#x")) {
      return String.fromCodePoint(Number.parseInt(lower.slice(2), 16));
    }
    if (lower.startsWith("#")) {
      return String.fromCodePoint(Number.parseInt(lower.slice(1), 10));
    }
    return ENTITIES[lower] ?? m;
  });
}

/** Turn source HTML (sometimes entity-escaped HTML) into readable plain text. */
export function htmlToText(input: string | null | undefined): string {
  if (!input) return "";
  let s = input;
  // Greenhouse sends HTML escaped once more (&lt;p&gt;).
  if (!/<[a-z!/]/i.test(s) && /&lt;[a-z!/]/i.test(s)) s = decodeEntities(s);
  s = s
    .replace(/<(script|style)[\s\S]*?<\/\1>/gi, " ")
    .replace(/<br\s*\/?>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<\/(p|div|h[1-6]|li|ul|ol|tr|section)>/gi, "\n")
    .replace(/<[^>]+>/g, " ");
  s = decodeEntities(s);
  return s
    .split("\n")
    .map((line) => line.replace(/[ \t ]+/g, " ").trim())
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
}

/** Lowercase, strip accents and punctuation; for keys and matching. */
export function normalize(s: string): string {
  return s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9+#]+/g, " ")
    .trim();
}

const COMPANY_SUFFIX =
  /\b(inc|llc|ltd|limited|gmbh|ag|srl|s r l|sa|bv|plc|corp|corporation|co)\b/g;

/** Same company + title + first place word = same job, whatever the source. */
export function dedupeKey(
  company: string,
  title: string,
  location: string,
): string {
  const c = normalize(company)
    .replace(COMPANY_SUFFIX, "")
    .replace(/\s+/g, " ")
    .trim();
  const t = normalize(title);
  const l = normalize(location.split(/[,;/|(]/)[0] ?? "");
  return `${c}|${t}|${l}`;
}

export function clip(s: string, max: number): string {
  return s.length > max ? `${s.slice(0, max)}…` : s;
}

export function toIso(value: unknown): string | null {
  if (value === null || value === undefined || value === "") return null;
  let d: Date;
  if (typeof value === "number") {
    d = new Date(value < 1e12 ? value * 1000 : value);
  } else {
    d = new Date(String(value));
  }
  return Number.isNaN(d.getTime()) ? null : d.toISOString();
}

export function splitList(s: string): string[] {
  return s
    .split(/[,\n]/)
    .map((x) => x.trim())
    .filter(Boolean);
}
