import {
  adzuna,
  arbeitnow,
  ashby,
  greenhouse,
  lever,
  remotive,
  workingNomads,
} from "./apis.ts";
import type { Source } from "./common.ts";
import { googleJobs } from "./google.ts";
import { bestjobs, ejobs } from "./romania.ts";

export const SOURCES: Source[] = [
  arbeitnow,
  remotive,
  workingNomads,
  greenhouse,
  lever,
  ashby,
  adzuna,
  ejobs,
  bestjobs,
  googleJobs,
];
