/**
 * Starts the browser used for applying. Production uses the Camoufox build
 * baked into the image, the same one the job-board extractors use. Tests set
 * AUTO_APPLY_BROWSER=chromium to use a locally installed Chromium.
 */
import type { Browser } from "playwright";

export async function launchAutoApplyBrowser(): Promise<Browser> {
  const playwright = await import("playwright");
  if (process.env.AUTO_APPLY_BROWSER === "chromium") {
    return playwright.chromium.launch({
      headless: true,
      executablePath: process.env.AUTO_APPLY_CHROMIUM_PATH || undefined,
      args: ["--no-sandbox"],
    });
  }
  const { createLaunchOptions } = await import("browser-utils");
  const { launchOptions } = await createLaunchOptions({ headless: true });
  return playwright.firefox.launch(launchOptions);
}
