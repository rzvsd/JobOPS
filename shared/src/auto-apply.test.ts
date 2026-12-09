import { describe, expect, it } from "vitest";
import {
  detectAtsTarget,
  detectAtsTargetForJob,
  normalizeApplicantFacts,
} from "./auto-apply";

describe("detectAtsTarget", () => {
  it("recognises the four supported form hosts", () => {
    expect(
      detectAtsTarget(
        "https://job-boards.greenhouse.io/gitlab/jobs/8638232002",
      ),
    ).toEqual({
      kind: "greenhouse",
      applyUrl: "https://job-boards.greenhouse.io/gitlab/jobs/8638232002",
    });
    expect(
      detectAtsTarget(
        "https://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666",
      ),
    ).toEqual({
      kind: "lever",
      applyUrl:
        "https://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666/apply",
    });
    expect(
      detectAtsTarget(
        "https://jobs.ashbyhq.com/acme/0a1b2c3d-1111-2222-3333-444455556666?utm=x",
      )?.applyUrl,
    ).toBe(
      "https://jobs.ashbyhq.com/acme/0a1b2c3d-1111-2222-3333-444455556666/application",
    );
    expect(
      detectAtsTarget("https://apply.workable.com/acme/j/AB12CD34EF/")
        ?.applyUrl,
    ).toBe("https://apply.workable.com/acme/j/AB12CD34EF/apply/");
  });

  it("rejects LinkedIn, Workday, board listings and junk", () => {
    for (const url of [
      "https://www.linkedin.com/jobs/view/123",
      "https://acme.wd3.myworkdayjobs.com/en-US/careers/job/1",
      "https://job-boards.greenhouse.io/gitlab",
      "https://jobs.lever.co/acme",
      "javascript:alert(1)",
      "",
      null,
    ]) {
      expect(detectAtsTarget(url)).toBeNull();
    }
  });

  it("prefers the application link, then the direct link", () => {
    expect(
      detectAtsTargetForJob({
        applicationLink: "https://www.linkedin.com/jobs/view/1",
        jobUrlDirect: "https://boards.greenhouse.io/acme/jobs/42",
        jobUrl: "https://www.linkedin.com/jobs/view/1",
      })?.kind,
    ).toBe("greenhouse");
  });
});

describe("normalizeApplicantFacts", () => {
  it("keeps known string keys, trims and drops the rest", () => {
    const facts = normalizeApplicantFacts({
      phone: "  +40 700 000 000 ",
      city: 5,
      hacker: "x",
    });
    expect(facts.phone).toBe("+40 700 000 000");
    expect(facts.city).toBe("");
    expect("hacker" in facts).toBe(false);
  });
});
