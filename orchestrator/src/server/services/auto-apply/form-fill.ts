/**
 * Types the chosen answers into the form, presses Submit and reads what the
 * site says back. It never tries to get past a CAPTCHA, a login or an email
 * verification code: those end the attempt and the job goes to the user.
 */
import type { AutoApplyReasonCode } from "@shared/types";
import type { Frame, Page } from "playwright";
import type { FieldAnswer } from "./answers";
import {
  type FormScope,
  fieldSelector,
  optionSelector,
  type ScannedField,
} from "./form-scan";

export class FormProblem extends Error {
  constructor(
    readonly code: AutoApplyReasonCode,
    message: string,
  ) {
    super(message);
    this.name = "FormProblem";
  }
}

const CLOSED_PATTERN =
  /no longer (open|available|accepting|active)|job (is |has been )?(closed|filled|removed)|position (is |has been )?(closed|filled)|posting (is |has been )?(closed|removed)|job not found|page not found|couldn'?t find (this|that|the) (job|page)/i;
const CONFIRMATION_PATTERN =
  /thank you for (applying|your application|your interest)|thanks for applying|application (has been|was|is) (submitted|received|sent)|we('ve| have) received your application|application submitted|successfully (applied|submitted)|your application is on its way/i;
const CONFIRMATION_URL_PATTERN =
  /confirmation|\/thanks|thank-you|submitted|success/i;
const VERIFICATION_PATTERN =
  /(verification|security|confirmation) code|enter the code|code (we )?sent to/i;
const ATS_FRAME_PATTERN =
  /greenhouse\.io|lever\.co|ashbyhq\.com|workable\.com/i;
const SUBMIT_TEXT_PATTERN =
  /^(submit( your| my)? application|submit|apply( now)?|send( my)? application|trimite( aplicația)?)$/i;

export async function pageText(scope: FormScope): Promise<string> {
  return scope
    .evaluate("document.body ? document.body.innerText.slice(0, 20000) : ''")
    .then((text) => String(text))
    .catch(() => "");
}

/** The form may live in an embedded frame on a company's own career page. */
export async function findFormScope(page: Page): Promise<FormScope> {
  const frames = page
    .frames()
    .filter(
      (frame: Frame) =>
        frame !== page.mainFrame() && ATS_FRAME_PATTERN.test(frame.url()),
    );
  for (const frame of frames) {
    const inputs = await frame
      .locator("input:not([type=hidden]), textarea")
      .count()
      .catch(() => 0);
    if (inputs >= 3) return frame;
  }
  return page;
}

async function visibleFrameCount(page: Page, pattern: RegExp): Promise<number> {
  let count = 0;
  for (const element of await page.locator("iframe").all()) {
    const src = (await element.getAttribute("src").catch(() => null)) ?? "";
    if (!pattern.test(src)) continue;
    const box = await element.boundingBox().catch(() => null);
    // The invisible reCAPTCHA badge and zero-size helper frames are not a
    // puzzle to solve; a challenge is a large, visible frame.
    if (box && box.width >= 200 && box.height >= 60) count += 1;
  }
  return count;
}

export async function hasVisibleCaptcha(page: Page): Promise<boolean> {
  return (
    (await visibleFrameCount(
      page,
      /hcaptcha\.com|recaptcha\/(api2|enterprise)\/(anchor|bframe)|challenges\.cloudflare\.com|arkoselabs|funcaptcha/i,
    )) > 0
  );
}

/** Stops early on pages that cannot be applied to by the bot. */
export async function checkPageBeforeFilling(
  page: Page,
  scope: FormScope,
  fields: ScannedField[],
): Promise<void> {
  const text = await pageText(scope);
  const passwordFields = await scope
    .locator("input[type=password]")
    .count()
    .catch(() => 0);
  if (passwordFields > 0) {
    throw new FormProblem(
      "login_required",
      "The site asks for an account and password before applying.",
    );
  }
  const answerable = fields.filter((field) => field.kind !== "file");
  if (answerable.length < 2) {
    if (CLOSED_PATTERN.test(text)) {
      throw new FormProblem("job_closed", "The job is no longer open.");
    }
    throw new FormProblem(
      "form_not_found",
      "No application form was found on the page.",
    );
  }
  if (await hasVisibleCaptcha(page)) {
    throw new FormProblem(
      "captcha",
      "The form shows a CAPTCHA that only a person may solve.",
    );
  }
}

async function fillCombobox(
  scope: FormScope,
  field: ScannedField,
  value: string,
): Promise<void> {
  const input = scope.locator(fieldSelector(field.id));
  await input.click({ timeout: 5000 });
  await input.fill(value);
  const options = scope.locator('[role="option"]');
  await options.first().waitFor({ state: "visible", timeout: 5000 });
  const texts = (await options.allTextContents()).map((text) =>
    text.replace(/\s+/g, " ").trim().toLowerCase(),
  );
  const wanted = value.trim().toLowerCase();
  let index = texts.indexOf(wanted);
  if (index < 0) index = texts.findIndex((text) => text.startsWith(wanted));
  if (index < 0) index = texts.findIndex((text) => text.includes(wanted));
  if (index < 0) {
    await input.press("Escape").catch(() => undefined);
    throw new Error(`no choice matching "${value}"`);
  }
  await options.nth(index).click({ timeout: 5000 });
}

async function clickOption(
  scope: FormScope,
  field: ScannedField,
  value: string,
): Promise<void> {
  const index = field.options.indexOf(value);
  if (index < 0) throw new Error(`no choice "${value}"`);
  const option = scope.locator(optionSelector(field.id, index));
  if (field.inputType === "button") {
    await option.click({ timeout: 5000 });
    return;
  }
  // Styled radio buttons often hide the real input under a label.
  await option.check({ timeout: 5000 }).catch(async () => {
    await option.check({ force: true, timeout: 5000 });
  });
}

export interface FillFiles {
  resumePath: string;
  coverLetterPath: string | null;
}

/** Fills every answered field. Throws FormProblem when a required one fails. */
export async function fillForm(
  scope: FormScope,
  fields: ScannedField[],
  answers: FieldAnswer[],
  files: FillFiles,
): Promise<void> {
  const byId = new Map(fields.map((field) => [field.id, field]));
  for (const answer of answers) {
    const field = byId.get(answer.fieldId);
    if (!field || answer.action === "skip" || answer.action === "unknown") {
      continue;
    }
    const locator = scope.locator(fieldSelector(field.id));
    try {
      if (answer.action === "upload") {
        const path =
          answer.file === "resume" ? files.resumePath : files.coverLetterPath;
        if (path) await locator.setInputFiles(path, { timeout: 15000 });
      } else if (answer.action === "check") {
        await locator.check({ timeout: 5000 }).catch(async () => {
          await locator.check({ force: true, timeout: 5000 });
        });
      } else if (field.kind === "select") {
        await locator.selectOption({ label: answer.value }, { timeout: 5000 });
      } else if (field.kind === "combobox") {
        await fillCombobox(scope, field, answer.value);
      } else if (field.kind === "radio") {
        await clickOption(scope, field, answer.value);
      } else if (field.kind === "checkbox_group") {
        for (const value of answer.values ?? [answer.value]) {
          await clickOption(scope, field, value);
        }
      } else {
        await locator.fill(answer.value, { timeout: 5000 });
      }
    } catch (error) {
      if (!field.required) continue;
      const detail = error instanceof Error ? error.message : String(error);
      throw new FormProblem(
        "error",
        `Could not fill "${field.label.slice(0, 80)}" (${detail.slice(0, 120)}).`,
      );
    }
  }
}

async function findSubmitButton(scope: FormScope) {
  const candidates = scope.locator(
    'button, input[type="submit"], [role="button"]',
  );
  const count = await candidates.count();
  let fallback: number | null = null;
  for (let index = count - 1; index >= 0; index -= 1) {
    const candidate = candidates.nth(index);
    if (!(await candidate.isVisible().catch(() => false))) continue;
    const text = (
      (await candidate.innerText().catch(() => "")) ||
      (await candidate.getAttribute("value").catch(() => "")) ||
      ""
    )
      .replace(/\s+/g, " ")
      .trim();
    if (SUBMIT_TEXT_PATTERN.test(text)) return candidate;
    const type = await candidate.getAttribute("type").catch(() => null);
    if (type === "submit" && fallback === null) fallback = index;
  }
  return fallback === null ? null : candidates.nth(fallback);
}

export type SubmitResult =
  | { status: "submitted" }
  | { status: "problem"; code: AutoApplyReasonCode; message: string }
  /** Submit was pressed; the site neither confirmed nor complained. */
  | { status: "unconfirmed" };

async function visibleErrors(scope: FormScope): Promise<string[]> {
  const script = `(() => {
    const clean = (text) => (text || "").replace(/\\s+/g, " ").trim();
    const nodes = Array.from(document.querySelectorAll(
      '[role="alert"], [aria-invalid="true"], [class*="error" i]:not(html):not(body)'
    ));
    const out = [];
    for (const node of nodes) {
      if (node.getClientRects().length === 0) continue;
      let text = clean(node.textContent);
      if (!text && node.getAttribute("aria-invalid") === "true") {
        const id = node.getAttribute("id");
        const label = id ? document.querySelector('label[for="' + CSS.escape(id) + '"]') : null;
        text = "Problem with: " + clean(label ? label.textContent : node.getAttribute("name"));
      }
      if (text && text.length < 300 && !out.includes(text)) out.push(text);
      if (out.length >= 5) break;
    }
    return out;
  })()`;
  return scope
    .evaluate(script)
    .then((value) => (Array.isArray(value) ? value.map(String) : []))
    .catch(() => []);
}

/** Presses Submit and waits for the site's verdict. */
export async function submitForm(
  page: Page,
  scope: FormScope,
  timeoutMs = 30000,
): Promise<SubmitResult> {
  const button = await findSubmitButton(scope);
  if (!button) {
    return {
      status: "problem",
      code: "form_not_found",
      message: "The form has no Submit button the bot recognises.",
    };
  }
  const urlBefore = page.url();
  // Wording like "thank you for your interest" can sit on the form itself.
  // Only a confirmation that was not there before Submit counts.
  const confirmedBefore = CONFIRMATION_PATTERN.test(
    `${await pageText(page)}\n${scope === page ? "" : await pageText(scope)}`,
  );
  await button.scrollIntoViewIfNeeded().catch(() => undefined);
  await button.click({ timeout: 10000 });

  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    await page.waitForTimeout(1000);
    const liveScope =
      scope === page || page.frames().includes(scope as Frame) ? scope : page;
    const text = `${await pageText(page)}\n${
      liveScope === page ? "" : await pageText(liveScope)
    }`;
    const formGone = !(await button.isVisible().catch(() => false));
    if (
      (CONFIRMATION_PATTERN.test(text) && (!confirmedBefore || formGone)) ||
      (page.url() !== urlBefore && CONFIRMATION_URL_PATTERN.test(page.url()))
    ) {
      return { status: "submitted" };
    }
    if (await hasVisibleCaptcha(page)) {
      return {
        status: "problem",
        code: "captcha",
        message: "The site asked for a CAPTCHA after Submit was pressed.",
      };
    }
    if (VERIFICATION_PATTERN.test(text)) {
      return {
        status: "problem",
        code: "verification_code",
        message: "The site emailed a verification code to finish applying.",
      };
    }
    const errors = await visibleErrors(liveScope);
    if (errors.length > 0 && Date.now() > deadline - timeoutMs + 4000) {
      return {
        status: "problem",
        code: "validation_error",
        message: `The form rejected the answers: ${errors.join("; ").slice(0, 300)}`,
      };
    }
  }
  return { status: "unconfirmed" };
}
