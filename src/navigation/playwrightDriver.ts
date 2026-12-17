/**
 * NavDriver over a Playwright page (tests and benchmark). Playwright is not an
 * app dependency: it is resolved at run time (NODE_PATH or a local install).
 */
import { createRequire } from "node:module";
import type { NavDriver } from "./observation";
import { navPageScript, type PageRuntimeCommand } from "./pageRuntime";

export type PwPage = {
  evaluate(script: string): Promise<unknown>;
  goto(url: string, opts?: { waitUntil?: string }): Promise<unknown>;
  waitForLoadState(state: string, opts?: { timeout?: number }): Promise<void>;
  url(): string;
  close(): Promise<void>;
};
export type PwBrowser = { newPage(): Promise<PwPage>; close(): Promise<void> };

export async function launchChromium(): Promise<PwBrowser> {
  const pw = createRequire(import.meta.url)("playwright") as { chromium: { launch(): Promise<PwBrowser> } };
  return pw.chromium.launch();
}

export function playwrightDriver(page: PwPage): NavDriver {
  const exec = async (cmd: PageRuntimeCommand, retried = false): Promise<unknown> => {
    try {
      return await page.evaluate(navPageScript(cmd));
    } catch (err) {
      const msg = String((err as Error)?.message ?? err);
      if (!retried && /context was destroyed|navigation|Target closed/i.test(msg)) {
        await page.waitForLoadState("load", { timeout: 6000 }).catch(() => {});
        return exec(cmd, true);
      }
      throw err;
    }
  };
  return {
    exec: (cmd) => exec(cmd),
    load: async (url) => {
      await page.goto(url, { waitUntil: "load" });
    },
    waitForLoad: async (ms = 3000) => {
      await page.waitForLoadState("load", { timeout: ms }).catch(() => {});
    },
    currentUrl: () => page.url(),
  };
}
