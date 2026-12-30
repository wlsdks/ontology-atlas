import { execFileSync } from "node:child_process";
import { homedir, hostname, userInfo } from "node:os";
import path from "node:path";

import type { Page } from "@playwright/test";

/** No picture or measure may hold anything of the computer that takes it: the example is all there is. */

const REPO = path.resolve(import.meta.dirname, "../../../..");
/** Whose home the example's folders lie in. */
const EXAMPLE_HOME = /^\/(?:Users|home)\/dana(?:\/|$)/;

const git = (...ask: string[]) => {
  try { return execFileSync("git", ["-C", REPO, ...ask], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).trim(); } catch { return ""; }
};

/** What names this computer or its person: account, home, machine, Git name and address, this checkout and its branch. */
const ownNames = (): string[] =>
  [...new Set([userInfo().username, homedir(), hostname(), hostname().split(".")[0]!, git("config", "user.name"), git("config", "user.email"), REPO, git("branch", "--show-current")])]
    .filter((name) => name.length > 3 && name !== "main");
let names: string[] | undefined;

/** The words in `text` that are not the example's, `own` being the names of this computer. */
export function foreignIn(text: string, own: readonly string[] = (names ??= ownNames())): string[] {
  const escaped = (name: string) => name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const homes = text.match(/\/(?:Users|home)\/[\w.-]+/g) ?? [];
  return [...own.filter((name) => new RegExp(`(?<![\\p{L}\\d])${escaped(name)}(?![\\p{L}\\d])`, "iu").test(text)), ...homes.filter((home) => !EXAMPLE_HOME.test(home))];
}

export function refuseForeign(text: string, where: string): void {
  // The words themselves stay out of the message, which ends up in logs.
  const foreign = foreignIn(text);
  if (foreign.length > 0) throw new Error(`${where} holds ${foreign.length} thing(s) that name this computer, not the example`);
}

/** Refuses a window that could show a real folder: only this machine's own server, in a browser with the stand-ins for the app, showing the example alone. */
export async function refuseRealWindow(page: Page): Promise<void> {
  const { host, isDriven, text } = await page.evaluate(() => ({
    host: location.hostname,
    isDriven: navigator.webdriver,
    text: [document.title, document.body.innerText, ...[...document.querySelectorAll("[title], [aria-label], input, textarea")].flatMap((each) => [each.getAttribute("title"), each.getAttribute("aria-label"), (each as HTMLInputElement).value])].filter(Boolean).join("\n"),
  }));
  if (!["127.0.0.1", "localhost"].includes(host) || !isDriven) throw new Error("pictures are taken only of a build served here, in a browser the capture opened");
  refuseForeign(text, "the window");
}
