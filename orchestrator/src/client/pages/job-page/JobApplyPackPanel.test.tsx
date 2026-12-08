import * as api from "@client/api";
import { renderWithQueryClient } from "@client/test/renderWithQueryClient";
import type { Job } from "@shared/types.js";
import { fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { JobApplyPackPanel } from "./JobApplyPackPanel";

vi.mock("@client/api", () => ({
  generateApplyPack: vi.fn(),
}));

const job = {
  id: "job-1",
  title: "Strategic Buyer",
  employer: "Acme",
  jobUrl: "https://board.example/1",
  applicationLink: "https://careers.acme.ro/apply/1",
  jobDescription: "Buy things",
  pdfPath: null,
} as unknown as Job;

describe("JobApplyPackPanel", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.generateApplyPack).mockResolvedValue({
      jobId: "job-1",
      coverLetter: "Dear hiring team",
      shortIntro: "Buyer with SAP MM",
      answers: [{ question: "Why us?", answer: "Your supply chain." }],
      checkYourself: ["Salary expectation"],
      applicationUrl: "https://careers.acme.ro/apply/1",
      noteId: "note-1",
      generatedAt: "2026-12-08T10:00:00Z",
    });
  });

  it("links to the company's form and shows the generated pack", async () => {
    renderWithQueryClient(<JobApplyPackPanel job={job} onViewPdf={vi.fn()} />);

    expect(
      screen.getByRole("link", { name: /Open application page/ }),
    ).toHaveAttribute("href", "https://careers.acme.ro/apply/1");
    expect(screen.getByText("No tailored CV yet")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /Create apply pack/ }));

    expect(await screen.findByText("Dear hiring team")).toBeInTheDocument();
    expect(screen.getByText("Your supply chain.")).toBeInTheDocument();
    expect(screen.getByText("Salary expectation")).toBeInTheDocument();
    expect(api.generateApplyPack).toHaveBeenCalledWith("job-1");
    expect(screen.getByRole("button", { name: /Rewrite/ })).toBeInTheDocument();
  });

  it("disables creation when the job has no description", () => {
    renderWithQueryClient(
      <JobApplyPackPanel
        job={{ ...job, jobDescription: null } as unknown as Job}
        onViewPdf={vi.fn()}
      />,
    );
    expect(
      screen.getByRole("button", { name: /Create apply pack/ }),
    ).toBeDisabled();
  });
});
