import { EMPTY_APPLICANT_FACTS } from "@shared/types";
import { describe, expect, it } from "vitest";
import { buildApplicant } from "./answers";

const profile = {
  basics: {
    name: "Ana Maria Pop",
    email: "ana@example.com",
    phone: "+40 700 000 000",
    location: { city: "Timisoara" },
    profiles: [
      { network: "GitHub", url: "https://github.com/ana" },
      { network: "LinkedIn", url: "https://www.linkedin.com/in/ana-pop" },
    ],
  },
};

describe("buildApplicant", () => {
  it("fills blank facts from the CV", () => {
    const applicant = buildApplicant(profile, EMPTY_APPLICANT_FACTS);

    expect(applicant.firstName).toBe("Ana");
    expect(applicant.lastName).toBe("Maria Pop");
    expect(applicant.facts.phone).toBe("+40 700 000 000");
    expect(applicant.facts.city).toBe("Timisoara");
    expect(applicant.facts.linkedinUrl).toBe(
      "https://www.linkedin.com/in/ana-pop",
    );
    expect(applicant.facts.country).toBe("");
  });

  it("keeps what the user typed", () => {
    const applicant = buildApplicant(profile, {
      ...EMPTY_APPLICANT_FACTS,
      city: "Cluj-Napoca",
      linkedinUrl: "https://www.linkedin.com/in/other",
    });

    expect(applicant.facts.city).toBe("Cluj-Napoca");
    expect(applicant.facts.linkedinUrl).toBe(
      "https://www.linkedin.com/in/other",
    );
  });
});
