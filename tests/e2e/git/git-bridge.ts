import type { Page } from "@playwright/test";

import { installDesktopRailRuntime, mountDesktopVault, type DesktopRuntimeOptions } from "../desktop-rail-arrival-harness";

/**
 * Git's own answers over the faked app runtime, for the bar's three presses and what it reads. The
 * shapes are Rust's: `git_status`, `git_incoming`, `git_repository_changes` and the count are the
 * answers Rust recorded in `tests/fixtures/git-screen/`, with a test's own facts laid over them;
 * `src/shared/lib/git/tauri-git.ts` mirrors `git_fetch`, `git_pull` and `git_push_only`.
 */
export interface GitAnswers {
  /** Laid over the harness's `git_status`: `main` following `origin/main`, nothing on either side. */
  status?: Record<string, unknown>;
  /** Changed files of the whole repository, for the rail and the bar; the folder's own count when absent. */
  changedFiles?: number | null;
  /** Minutes since the followed branch was fetched; `null` when no fetch is on record. */
  fetchedMinutesAgo?: number | null;
  prePushHook?: boolean;
  /** What an act answers, or the error it rejects with. */
  fetch?: ActAnswer;
  pull?: ActAnswer;
  push?: ActAnswer;
  setRemote?: ActAnswer;
}

export interface ActAnswer {
  answer?: unknown;
  error?: string;
  /** How long the act runs. */
  ms?: number;
  /** What `git_status` says differently once it is over. */
  then?: Record<string, unknown>;
}

/** What the harness's folder holds uncommitted. */
export const ORDER_EDITED = [{ path: "domains/order.md", status: "modified", kind: "domain", slug: "domains/order", renamedFrom: null }];

export async function installGitBridge(page: Page, git: GitAnswers = {}, options: DesktopRuntimeOptions = {}): Promise<void> {
  await installDesktopRailRuntime(page, {}, undefined, {
    ...options,
    gitStatus: { headHash: "f".repeat(40), headShortHash: "fffffff", ...git.status },
  });
  await page.addInitScript((answers: GitAnswers) => {
    const internals = (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> } }).__TAURI_INTERNALS__;
    const fallback = internals.invoke.bind(internals);
    let since: Record<string, unknown> = {};
    const acts: Record<string, ActAnswer | undefined> = {
      git_fetch: answers.fetch,
      git_pull: answers.pull,
      git_push_only: answers.push,
      git_set_remote: answers.setRemote,
    };
    const calls: string[] = [];
    (window as unknown as { __gitActs: string[] }).__gitActs = calls;
    internals.invoke = async (command, args) => {
      if (command in acts) {
        calls.push(command);
        const act = acts[command];
        if (!act) throw new Error(`no answer given for ${command}`);
        if (act.ms) await new Promise((resolve) => setTimeout(resolve, act.ms));
        since = { ...since, ...act.then };
        if (act.error) throw act.error;
        return act.answer;
      }
      if (command === "git_changed_file_count" && answers.changedFiles !== undefined) return answers.changedFiles;
      const answer = await fallback(command, args);
      if (command === "git_status") return { ...(answer as object), ...since };
      if (command === "git_incoming" && answers.fetchedMinutesAgo !== undefined) {
        return { ...(answer as object), lastCheck: answers.fetchedMinutesAgo === null ? null : Date.now() - answers.fetchedMinutesAgo * 60_000 };
      }
      if (command === "git_repository_changes") {
        return { ...(answer as object), hooks: { commit: false, prePush: answers.prePushHook ?? false } };
      }
      return answer;
    };
  }, git);
}

/** Goes to Git from the rail of an open folder, and past the route's crossfade, whose snapshot takes no press. */
async function arriveAtGit(page: Page): Promise<void> {
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
}

/** Opens the folder and then Git from the rail, as a person does. */
export async function openGit(page: Page, locale = "en"): Promise<void> {
  await mountDesktopVault(page, locale);
  await arriveAtGit(page);
}

/** A line of the sidebar by its name in the code: `changes`, `branches/feat`, `branch:feat/a`. Not the one in the picture of the screen that left for the map, which stands on for a moment. */
export const sideRow = (page: Page, key: string) => page.locator(`:not([data-testid="map-navigation-kept"] *)[data-side="${key}"] [data-row-index]`);

/** Presses a line of the sidebar, brought over the list first where the window has no room for it. */
export async function goToPlace(page: Page, key: string): Promise<void> {
  if (!(await page.getByTestId("git-side").isVisible())) await page.getByTestId("git-side-open").click();
  await sideRow(page, key).click();
  // In a small window it slides away with the choice, and holds the band once more until it is gone.
  await page.locator('[data-testid="git-side"][inert]').waitFor({ state: "detached" });
}

/** Git's documents, reached from the rail of the folder that is open. */
export async function openOntology(page: Page): Promise<void> {
  await arriveAtGit(page);
  await goToPlace(page, "ontology");
  await page.getByTestId("atlas-git-workbench").waitFor({ timeout: 60_000 });
}

/** Every Fetch, Pull, Push and remote address the page asked Git for, oldest first. */
export function gitActs(page: Page): Promise<string[]> {
  return page.evaluate(() => (window as unknown as { __gitActs: string[] }).__gitActs);
}
