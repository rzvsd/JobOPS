/** A job as a source hands it over, before it is stored. */
export interface JobInput {
  source: string;
  sourceId: string;
  title: string;
  company: string;
  location: string;
  remote: boolean;
  url: string;
  description: string;
  /** ISO date-time the source says the job was posted (or first listed). */
  postedAt: string;
  /** Country or region the source query was for, when the location text lacks it. */
  countryHint?: string;
}

export interface Job extends JobInput {
  id: string;
  firstSeenAt: string;
  lastSeenAt: string;
}

export interface Persona {
  id: number;
  name: string;
  keywords: string[];
  excludes: string[];
  places: string[];
  remote: boolean;
  updatedAt: string;
}

export type PersonaInput = Omit<Persona, "id" | "updatedAt">;

export interface JobState {
  saved: boolean;
  hidden: boolean;
  applied: boolean;
}

export interface Settings {
  adzunaAppId: string;
  adzunaAppKey: string;
  /** SerpApi key for Google Jobs (free plan: 250 searches a month). */
  serpapiKey: string;
  /** Google Jobs searches, one per line: "what @ where". Run once a day. */
  googleJobsSearches: string[];
  greenhouseBoards: string[];
  leverCompanies: string[];
  ashbyBoards: string[];
}

export interface RunRecord {
  id: number;
  startedAt: string;
  finishedAt: string | null;
  source: string;
  fetched: number;
  added: number;
  error: string | null;
}
