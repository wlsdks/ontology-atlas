import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { loadDesktopHarness, openFolderInApp, waitForAppScreen } from "../../lib/desktop-app/open-folder-in-app.mjs";
import { fakeTickets } from "./tickets-stub.mjs";
import { gitHistoryStubScripts } from "./git-history-stub.mjs";
import { nativeStubScripts } from "./native-stubs.mjs";
import { ownAgentFileScripts } from "./own-agent-files.mjs";
import { runSteps } from "./steps.mjs";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "../../..");
const SKIPPED_DIRECTORIES = new Set(["node_modules"]);

export const VAULT_DIR_ENV = "UI_LOOK_VAULT_DIR";
/** The `--do` steps as JSON, run on every route once its screen is ready. */
export const STEPS_ENV = "UI_LOOK_STEPS";
/** Which year My constellation is told (`tests/e2e/work-year-fixture.ts`). */
export const WORK_YEAR_ENV = "UI_LOOK_WORK_YEAR";

/** Every Markdown file under `dir`, keyed by its vault-relative path; dotfiles and dot-directories are skipped. */
export function readVaultFiles(directory) {
  const files = {};
  const walk = (relative) => {
    for (const entry of readdirSync(path.join(directory, relative), { withFileTypes: true })) {
      if (entry.name.startsWith(".") || SKIPPED_DIRECTORIES.has(entry.name)) continue;
      const child = relative ? `${relative}/${entry.name}` : entry.name;
      if (entry.isDirectory()) walk(child);
      else if (entry.isFile() && entry.name.endsWith(".md")) files[child] = readFileSync(path.join(directory, child), "utf8");
    }
  };
  walk("");
  return files;
}

export function routeLocale(route) {
  const first = route.split(/[/?#]/).find(Boolean);
  return first && existsSync(path.join(ROOT, "messages", `${first}.json`)) ? first : "en";
}

/** `ui:audit --setup` hook: opens a vault in the faked app runtime, then the route, then runs the steps. */
export default async function openVault(page, { url, route }) {
  const vaultDir = process.env[VAULT_DIR_ENV];
  const files = vaultDir ? readVaultFiles(vaultDir) : (await loadDesktopHarness()).storefrontFiles();
  await openFolderInApp(page, files, { baseUrl: url, locale: routeLocale(route) });
  for (const { script, arg } of await nativeStubScripts(files)) await page.addInitScript(script, arg);
  for (const { script, arg } of vaultDir ? gitHistoryStubScripts(vaultDir, files) : []) await page.addInitScript(script, arg);
  for (const { script, arg } of vaultDir ? await ownAgentFileScripts(vaultDir) : []) await page.addInitScript(script, arg);

  await fakeTickets(page, files);
  await page.goto(`${url}${route}`, { waitUntil: "networkidle" });
  // The folder is read again on this load; the screen is ready once that folder is open.
  await waitForAppScreen(page);
  await runSteps(page, JSON.parse(process.env[STEPS_ENV] || "[]"));
}
