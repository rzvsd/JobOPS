import { describe, expect, it, vi } from "vitest";
import {
  findAtsTargetInHtml,
  pagesToRead,
  resolveAtsTargetFromPages,
} from "./resolve-target";

const LEVER = "https://jobs.lever.co/acme/0a1b2c3d-1111-2222-3333-444455556666";

describe("pagesToRead", () => {
  it("never reads LinkedIn, Indeed or Glassdoor and drops duplicates", () => {
    expect(
      pagesToRead({
        applicationLink: "https://www.linkedin.com/jobs/view/1",
        jobUrlDirect: "https://ro.indeed.com/viewjob?jk=1",
        jobUrl: "https://www.glassdoor.co.uk/job-listing/1",
      }),
    ).toEqual([]);
    expect(
      pagesToRead({
        applicationLink: "https://acme.example/careers/1",
        jobUrlDirect: "https://acme.example/careers/1",
        jobUrl: "ftp://acme.example/1",
      }),
    ).toEqual(["https://acme.example/careers/1"]);
  });
});

describe("findAtsTargetInHtml", () => {
  it("finds the form behind an Apply link, a canonical link or escaped JSON", () => {
    expect(
      findAtsTargetInHtml(
        `<a class="btn" href="${LEVER}?utm_source=board&amp;x=1">Apply</a>`,
        "https://board.example/job/1",
      ),
    ).toEqual({ kind: "lever", applyUrl: `${LEVER}/apply` });
    expect(
      findAtsTargetInHtml(
        '<link rel="canonical" href="https://job-boards.greenhouse.io/acme/jobs/123">',
        "https://board.example/out/1",
      )?.kind,
    ).toBe("greenhouse");
    expect(
      findAtsTargetInHtml(
        '<script>{"applyUrl":"https:\\/\\/apply.workable.com\\/acme\\/j\\/AB12CD34EF\\/"}</script>',
        "https://board.example/job/1",
      )?.applyUrl,
    ).toBe("https://apply.workable.com/acme/j/AB12CD34EF/apply/");
  });

  it("treats the same form linked twice as one", () => {
    expect(
      findAtsTargetInHtml(
        `<a href="${LEVER}">Apply</a><a href="${LEVER}/apply">Apply now</a>`,
        "https://board.example/job/1",
      )?.applyUrl,
    ).toBe(`${LEVER}/apply`);
  });

  it("refuses a page that points at several different forms", () => {
    expect(
      findAtsTargetInHtml(
        `<a href="${LEVER}">Apply</a>
         <a href="https://jobs.lever.co/acme/99999999-1111-2222-3333-444455556666">Similar job</a>`,
        "https://board.example/job/1",
      ),
    ).toBeNull();
  });

  it("builds the form address for a careers page that embeds Greenhouse", () => {
    const html =
      '<script src="https://boards.greenhouse.io/embed/job_board/js?for=acme"></script>';
    expect(
      findAtsTargetInHtml(html, "https://acme.example/careers?gh_jid=4567"),
    ).toEqual({
      kind: "greenhouse",
      applyUrl:
        "https://boards.greenhouse.io/embed/job_app?for=acme&token=4567",
    });
    expect(
      findAtsTargetInHtml(html, "https://acme.example/careers"),
    ).toBeNull();
    // Another job's form linked on the same page makes it ambiguous.
    expect(
      findAtsTargetInHtml(
        `${html}<a href="https://boards.greenhouse.io/acme/jobs/9999">Related</a>`,
        "https://acme.example/careers?gh_jid=4567",
      ),
    ).toBeNull();
  });

  it("returns null for pages with no supported form", () => {
    expect(
      findAtsTargetInHtml(
        '<a href="https://acme.wd3.myworkdayjobs.com/x/job/1">Apply</a>',
        "https://board.example/job/1",
      ),
    ).toBeNull();
  });
});

describe("resolveAtsTargetFromPages", () => {
  it("moves on to the next page when one cannot be read", async () => {
    const fetchPage = vi.fn(async (url: string) => {
      if (url.includes("broken")) throw new Error("blocked");
      return `<a href="${LEVER}">Apply</a>`;
    });
    const target = await resolveAtsTargetFromPages(
      {
        applicationLink: "https://broken.example/1",
        jobUrlDirect: null,
        jobUrl: "https://board.example/job/1",
      },
      fetchPage,
    );
    expect(target?.kind).toBe("lever");
    expect(fetchPage).toHaveBeenCalledTimes(2);
  });

  it("uses the address a listing redirects to", async () => {
    const job = {
      applicationLink: null,
      jobUrlDirect: null,
      jobUrl: "https://board.example/out/1",
    };
    const redirectTo =
      (final: string, html: string) =>
      async (
        url: string,
        _signal: AbortSignal,
        onDestination?: (url: URL) => void,
      ) => {
        onDestination?.(new URL(url));
        onDestination?.(new URL(final));
        return html;
      };
    expect(
      await resolveAtsTargetFromPages(job, redirectTo(LEVER, "<p>Form</p>")),
    ).toEqual({ kind: "lever", applyUrl: `${LEVER}/apply` });
    expect(
      (
        await resolveAtsTargetFromPages(
          job,
          redirectTo(
            "https://acme.example/careers?gh_jid=4567",
            '<script src="https://boards.greenhouse.io/embed/job_board/js?for=acme"></script>',
          ),
        )
      )?.applyUrl,
    ).toBe("https://boards.greenhouse.io/embed/job_app?for=acme&token=4567");
  });

  it("refuses a listing that redirects to a board it never reads", async () => {
    const requested: string[] = [];
    const target = await resolveAtsTargetFromPages(
      {
        applicationLink: null,
        jobUrlDirect: null,
        jobUrl: "https://board.example/out/1",
      },
      async (url, _signal, onDestination) => {
        for (const hop of [url, "https://www.linkedin.com/jobs/view/1"]) {
          onDestination?.(new URL(hop));
          requested.push(hop);
        }
        return `<a href="${LEVER}">Apply</a>`;
      },
    );
    expect(target).toBeNull();
    expect(requested).toEqual(["https://board.example/out/1"]);
  });

  it("reads nothing for a LinkedIn-only job", async () => {
    const fetchPage = vi.fn(async () => "");
    expect(
      await resolveAtsTargetFromPages(
        {
          applicationLink: null,
          jobUrlDirect: null,
          jobUrl: "https://www.linkedin.com/jobs/view/1",
        },
        fetchPage,
      ),
    ).toBeNull();
    expect(fetchPage).not.toHaveBeenCalled();
  });
});
