import { fireEvent, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { beforeEach, describe, expect, it, vi } from "vitest";
import * as api from "../api";
import { renderWithQueryClient } from "../test/renderWithQueryClient";
import { FollowUpsPage } from "./FollowUpsPage";

vi.mock("../api", () => ({
  getDueFollowUps: vi.fn(),
  draftFollowUp: vi.fn(),
  markFollowUpSent: vi.fn(),
}));

describe("FollowUpsPage", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(api.getDueFollowUps).mockResolvedValue({
      items: [
        {
          jobId: "job-1",
          title: "Strategic Buyer",
          employer: "Acme",
          appliedAt: "2026-11-28T10:00:00Z",
          daysSinceApplied: 9,
          contactEmail: "hr@acme.ro",
          jobUrl: "https://example.com/1",
        },
      ],
    });
    vi.mocked(api.draftFollowUp).mockResolvedValue({
      jobId: "job-1",
      to: "hr@acme.ro",
      subject: "Strategic Buyer application",
      body: "Hello,\n\nFollowing up.\n\nAna",
      gmailComposeUrl: "https://mail.google.com/mail/?view=cm",
      mailtoUrl: "mailto:hr%40acme.ro",
    });
    vi.mocked(api.markFollowUpSent).mockResolvedValue({ jobId: "job-1" });
  });

  it("drafts an email and links to Gmail compose", async () => {
    renderWithQueryClient(
      <MemoryRouter>
        <FollowUpsPage />
      </MemoryRouter>,
    );

    expect(await screen.findByText("Strategic Buyer")).toBeInTheDocument();
    expect(screen.getByText("Applied 9 days ago")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: /write follow-up/i }));

    const subject = await screen.findByLabelText("Subject");
    expect(subject).toHaveValue("Strategic Buyer application");
    const gmail = screen.getByRole("link", { name: /open in gmail/i });
    const href = new URL(gmail.getAttribute("href") ?? "");
    expect(href.searchParams.get("to")).toBe("hr@acme.ro");
    expect(href.searchParams.get("body")).toContain("Following up.");

    fireEvent.click(screen.getByRole("button", { name: /i sent it/i }));
    await waitFor(() =>
      expect(api.markFollowUpSent).toHaveBeenCalledWith("job-1"),
    );
  });

  it("shows an empty state when nothing is due", async () => {
    vi.mocked(api.getDueFollowUps).mockResolvedValue({ items: [] });
    renderWithQueryClient(
      <MemoryRouter>
        <FollowUpsPage />
      </MemoryRouter>,
    );
    expect(await screen.findByText("Nothing to follow up")).toBeInTheDocument();
  });
});
