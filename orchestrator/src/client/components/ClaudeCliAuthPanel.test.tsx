import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ClaudeCliAuthPanel } from "./ClaudeCliAuthPanel";

const signedOut = {
  loggedIn: false,
  authMethod: null,
  loginExpiresAt: null,
  flow: {
    status: "idle" as const,
    loginUrl: null,
    message: null,
    startedAt: null,
  },
};
const waiting = {
  ...signedOut,
  flow: {
    status: "waiting_for_code" as const,
    loginUrl: "https://claude.com/cai/oauth/authorize?state=abc",
    message: null,
    startedAt: "2026-12-11T10:00:00.000Z",
  },
};
const signedIn = {
  ...signedOut,
  loggedIn: true,
  flow: { ...signedOut.flow, status: "completed" as const },
};

describe("ClaudeCliAuthPanel", () => {
  it("walks through link, code and signed-in state", async () => {
    const authApi = {
      getStatus: vi.fn().mockResolvedValue(signedOut),
      start: vi.fn().mockResolvedValue(waiting),
      submitCode: vi.fn().mockResolvedValue(signedIn),
    };
    render(<ClaudeCliAuthPanel authApi={authApi} isBusy={false} />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Start sign-in" }),
    );
    const link = await screen.findByRole("link", {
      name: /Open Claude sign-in page/,
    });
    expect(link).toHaveAttribute("href", waiting.flow.loginUrl);

    fireEvent.change(screen.getByLabelText("Code from the Claude page"), {
      target: { value: " abc#def " },
    });
    fireEvent.click(screen.getByRole("button", { name: "Finish sign-in" }));

    await waitFor(() =>
      expect(authApi.submitCode).toHaveBeenCalledWith("abc#def"),
    );
    expect(await screen.findByText("Signed in")).toBeInTheDocument();
  });

  it("shows why a code was refused", async () => {
    const authApi = {
      getStatus: vi.fn().mockResolvedValue(waiting),
      start: vi.fn(),
      submitCode: vi.fn().mockResolvedValue({
        ...signedOut,
        flow: {
          ...signedOut.flow,
          status: "failed" as const,
          message: "Claude did not accept the code.",
        },
      }),
    };
    render(<ClaudeCliAuthPanel authApi={authApi} isBusy={false} />);

    fireEvent.change(
      await screen.findByLabelText("Code from the Claude page"),
      { target: { value: "bad" } },
    );
    fireEvent.click(screen.getByRole("button", { name: "Finish sign-in" }));

    expect(
      await screen.findByText("Claude did not accept the code."),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("button", { name: "Start sign-in" }),
    ).toBeInTheDocument();
  });

  it("shows the new link when signing in again", async () => {
    const authApi = {
      getStatus: vi.fn().mockResolvedValue(signedIn),
      start: vi.fn().mockResolvedValue({ ...waiting, loggedIn: true }),
      submitCode: vi.fn(),
    };
    render(<ClaudeCliAuthPanel authApi={authApi} isBusy={false} />);

    fireEvent.click(
      await screen.findByRole("button", { name: "Sign in again" }),
    );

    expect(
      await screen.findByRole("link", { name: /Open Claude sign-in page/ }),
    ).toBeInTheDocument();
    expect(
      screen.getByLabelText("Code from the Claude page"),
    ).toBeInTheDocument();
  });

  it("stays hidden when the server does not offer it", async () => {
    const authApi = {
      getStatus: vi.fn().mockRejectedValue(new Error("Forbidden")),
      start: vi.fn(),
      submitCode: vi.fn(),
    };
    const { container } = render(
      <ClaudeCliAuthPanel authApi={authApi} isBusy={false} />,
    );

    await waitFor(() => expect(authApi.getStatus).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
