import { expect, test, type Page } from "@playwright/test";

import type { AutoPullNewsNow, AutoPullNow, AutoPullState } from "../../../src/shared/contract/git-auto-pull";
import { DESKTOP_VAULT_ROOT } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { AUTO_PULL_OFF } from "../no-auto-pull";
import { gitActs, installGitBridge, openGit, type GitAnswers } from "./git-bridge";

/** The switch that lets new commits of origin's main come in by themselves, and what the bar says of it. */

const at = (minutesAgo: number) => new Date(Date.now() - minutesAgo * 60_000).toISOString();
const [BEFORE, AFTER] = ["b".repeat(40), "a".repeat(40)];
const on = (state: AutoPullState, more: Partial<AutoPullNow> = {}): AutoPullNow => ({ ...AUTO_PULL_OFF, isOn: true, state, ...more });
const moved = (): AutoPullNow["moves"] => [{ at: at(3), before: BEFORE, after: AFTER, commits: 2, title: "feat(map): keep the last place" }];

const press = (page: Page) => page.getByTestId("git-auto-pull-state");
const toggle = (page: Page) => page.getByRole("switch", { name: "Auto-pull main" });
const value = (page: Page) => press(page).locator("[data-press-label]");
const panel = (page: Page) => page.getByTestId("git-auto-pull-panel");

/** Rust's side: what it holds now, and telling the page that it changed. */
async function pullsOn(page: Page, first: AutoPullNow, { git = {}, isKept = true }: { git?: GitAnswers; isKept?: boolean } = {}) {
  const rust = { now: first, seen: 0, asked: 0, looks: 0, needsPerson: [] as AutoPullNewsNow["needsPerson"] };
  let changes = 0;
  let tellNews: (news: AutoPullNewsNow) => void = () => {};
  let wanted = false;
  await installGitBridge(page, git);
  await fakeOperations(page, {
    auto_pull_read: () => rust.now,
    auto_pull_seen: () => {
      rust.seen += 1;
      rust.now = on({ kind: "current" }, { askedAt: at(1), moves: rust.now.moves });
      return null as never;
    },
    auto_pull_ask: () => {
      rust.asked += 1;
      return null as never;
    },
    auto_pull_look: () => {
      rust.looks += 1;
      return null as never;
    },
    auto_pull_news: {
      open: (_, tell) => {
        tellNews = tell.item;
        tell.snapshot({ changes, needsPerson: rust.needsPerson });
      },
    },
    auto_pull_set: {
      offer: ({ isOn }) => {
        wanted = isOn;
        return { shown: null };
      },
      press: () => {
        if (!isKept) return [{ kind: "not-done", failure: { code: "auto-pull-not-kept", class: "outside", retry: { kind: "ask" } } }];
        rust.now = wanted ? on({ kind: "checking", before: null }) : AUTO_PULL_OFF;
        return [{ kind: "done", did: null }];
      },
    },
  });
  const becomes = (now: AutoPullNow) => {
    rust.now = now;
    changes += 1;
    tellNews({ changes, needsPerson: rust.needsPerson });
  };
  return { rust, becomes };
}

test("a person switches it on, sees what it brought, opens where main was, and switches it off", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const { rust, becomes } = await pullsOn(page, AUTO_PULL_OFF);
  await openGit(page);
  await expect(toggle(page)).not.toBeChecked();
  await expect(press(page), "off is said by the switch alone").toBeHidden();

  await toggle(page).click();
  await expect(toggle(page)).toBeChecked();
  await expect(value(page)).toHaveText("Checking origin");
  becomes(on({ kind: "brought", at: at(3), commits: 2 }, { askedAt: at(3), moves: moved() }));
  await expect(value(page)).toHaveText(/ · 2 commits$/);

  await press(page).click();
  await expect(panel(page)).toContainText("main is up to date");
  await expect(value(page), "what was seen is news no more").toHaveText("Up to date");
  expect(rust.seen).toBe(1);
  await expect(panel(page)).toContainText("feat(map): keep the last place and 1 more");
  await page.keyboard.press("Escape");
  await expect(panel(page)).toHaveCount(0);
  await expect(press(page)).toBeFocused();
  await press(page).click();
  await panel(page).getByRole("button", { name: /2 commits brought into main/ }).click();
  await expect(page).toHaveURL(new RegExp(`tab=history.*commit=${BEFORE}`));

  await toggle(page).click();
  await expect(toggle(page)).not.toBeChecked();
  expect(await gitActs(page), "no press of Git's own was made").toEqual([]);
});

test("the bar names what it waits for, in one place and size, and the panel says what ends it", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const { becomes } = await pullsOn(page, on({ kind: "current" }, { askedAt: at(2) }));
  await openGit(page);
  await expect(value(page)).toHaveText("Up to date");
  const boxes = () => page.getByTestId("git-bar").locator("button:not(#git-auto-pull-panel *)").evaluateAll((all) => all.map((one) => one.getBoundingClientRect()).map(({ x, y, width, height }) => [x, y, width, height].map(Math.round).join(" ")));
  const before = await boxes();
  await press(page).click();
  const waits: [AutoPullState, string, string][] = [
    [{ kind: "files", files: 123, commits: 2 }, "Waiting: 123 uncommitted", "Stash them, and 2 commits come in. If you commit them, press Pull afterwards."],
    [{ kind: "agent", isWaiting: false, commits: 1 }, "Waiting: Claude Code", "When it is done, 1 commit comes in."],
    [{ kind: "agent", isWaiting: true, commits: 1 }, "Waiting: your answer", "Claude Code is waiting for your answer"],
    [{ kind: "unfinished", act: "rebase", commits: 2 }, "Waiting: Rebase", "If you finish it, press Pull afterwards."],
    [{ kind: "unsent", own: 1, commits: 2 }, "Waiting: 1 to push", "Press Pull to join both sides."],
    [{ kind: "in-way", file: "config/.env", commits: 2 }, "Waiting: file in the way", ".env is in the way"],
    [{ kind: "in-way", file: null, commits: 2 }, "Needs your Pull", "Press Pull to try it yourself."],
    [{ kind: "moment", commits: 2 }, "Waiting: just changed", "2 minutes"],
    [{ kind: "no-answer", sinceAt: at(20) }, "No answer from origin", "every 10 minutes"],
    [{ kind: "stopped", because: { kind: "open-twice", folders: ["/a/shop", "/a/shop-2"] }, commits: 2 }, "Pull failed", "shop, shop-2"],
    [{ kind: "stopped", because: { kind: "half-written", files: ["a/one.ts", "a/two.ts", "a/three.ts"], said: "error: unable to write file a/four.ts" }, commits: 2 }, "Pull failed", "one.ts, two.ts and 1 more came from origin and are not your change."],
    [{ kind: "stopped", because: { kind: "cannot-ask" }, commits: 0 }, "Cannot check origin", "Fetch in a terminal, and new commits still come in."],
  ];
  for (const [state, said, ends] of waits) {
    becomes(on(state));
    await expect(value(page)).toHaveText(said);
    await expect(panel(page)).toContainText(ends);
    expect(await value(page).evaluate((one) => one.scrollWidth - one.clientWidth), `${said} stands whole`).toBeLessThanOrEqual(0);
    expect(await boxes(), said).toEqual(before);
  }
  // The presses beside the panel act on the open folder, so a way out in another one names it.
  const there: AutoPullNow["place"] = { kind: "elsewhere", folder: "/Users/me/dev/shop-main" };
  becomes(on({ kind: "files", files: 1, commits: 1 }, { place: there, waitsSinceAt: at(180) }));
  await expect(panel(page)).toContainText("main is open in shop-main");
  await expect(panel(page)).toContainText("Waiting for 1 uncommitted file in shop-main");
  await expect(panel(page)).toContainText("press Pull there afterwards");
  await expect(panel(page)).toContainText("Waiting since");
  becomes(on({ kind: "unsent", own: 1, commits: 2 }, { place: there }));
  await expect(panel(page)).toContainText("Open shop-main and press Pull there");
  await expect(panel(page)).not.toContainText("Waiting since");
  becomes(on({ kind: "unsent", own: 1, commits: 2 }, { place: { kind: "nowhere" } }));
  await expect(panel(page)).toContainText("Switch to main, then press Pull");
  becomes(on({ kind: "stopped", because: { kind: "other-case", folder: "/Users/me/dev/shop-main", branch: "Main" }, commits: 2 }, { place: there }));
  await expect(panel(page)).toContainText("shop-main is on Main, not main.");
  await expect(panel(page)).toContainText("git checkout main");
  await expect(panel(page), "no commits go into that folder").not.toContainText("New commits go in there");
});

test("a refused sign-in is said in amber with a check beside it, and Needs you leads here", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const signIn: AutoPullState = { kind: "sign-in", sinceAt: at(30) };
  const { rust, becomes } = await pullsOn(page, on(signIn));
  rust.needsPerson = [{ folders: ["/the/other/worktree", DESKTOP_VAULT_ROOT], branch: "main", state: signIn, waitsSinceAt: null }, { folders: ["/elsewhere"], branch: "main", state: signIn, waitsSinceAt: null }];
  await openGit(page);
  await expect(value(page)).toHaveText("Sign in to origin");

  await page.getByTestId("app-nav-rail-item-forYou").click();
  const group = page.getByTestId("for-you-group-autoPull");
  await expect(group.getByRole("listitem"), "another folder's stands on its own list").toHaveCount(1);
  await group.getByRole("button").first().click();
  await expect(page.getByTestId("for-you-detail")).toContainText("Auto-pull cannot sign in to origin for main");
  await page.getByTestId("for-you-action").click();
  await press(page).click();
  await panel(page).getByRole("button", { name: "Check again" }).click();
  await expect.poll(() => rust.asked).toBe(1);
  expect(await gitActs(page), "the open branch may follow nothing, so its Fetch is not what is pressed").toEqual([]);
  rust.needsPerson = [];
  becomes(on({ kind: "current" }, { askedAt: at(0) }));
  await expect(value(page)).toHaveText("Up to date");
  await expect(panel(page).getByRole("button", { name: "Check again" })).toHaveCount(0);
});

test("an act of the page has Atlas look again, and its own ask of origin counts as the newest fetch", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const { rust } = await pullsOn(page, on({ kind: "files", files: 1, commits: 1 }, { askedAt: at(2) }), { git: { fetchedMinutesAgo: 60 * 20, status: { upstream: "origin/main" }, fetch: { answer: { ahead: 0, behind: 0 } } } });
  await openGit(page);
  await expect(page.getByTestId("git-fetch")).toContainText("2 min");
  await expect.poll(() => rust.looks).toBeGreaterThan(0);
  const before = rust.looks;
  await page.getByTestId("git-fetch").click();
  await expect.poll(() => rust.looks).toBeGreaterThan(before);
});

test("what cannot be switched says why, and a switch that was not kept stays as it was", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 760 });
  const { becomes } = await pullsOn(page, { ...AUTO_PULL_OFF, branch: "trunk", place: null, state: { kind: "no-branch" } }, { isKept: false });
  await openGit(page);
  const inert = page.getByRole("switch", { name: "Auto-pull trunk" });
  await expect(inert).toHaveAttribute("aria-disabled", "true");
  // Playwright takes a press that says why it cannot act for one that is off.
  await inert.click({ force: true });
  await expect(panel(page)).toContainText("Switch to trunk once, then turn this on.");
  const edge = await panel(page).evaluate((one) => one.getBoundingClientRect().right - innerWidth);
  expect(edge).toBeLessThanOrEqual(0);

  becomes({ ...AUTO_PULL_OFF, branch: "trunk", state: { kind: "no-origin-branch" } });
  await expect(panel(page)).toContainText("No origin/trunk since the last fetch");
  await expect(inert).toHaveAttribute("aria-disabled", "true");

  becomes(AUTO_PULL_OFF);
  await toggle(page).click();
  await expect(page.getByTestId("git-page")).toContainText("The switch could not be changed, so it stayed as it was.");
  await expect(toggle(page)).not.toBeChecked();
});

test("a narrow window keeps the switch by its name, and beside it the mark of what it waits for", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 760 });
  const { becomes } = await pullsOn(page, AUTO_PULL_OFF);
  await openGit(page);
  await expect(toggle(page)).toContainText("Auto-pull");
  await expect(press(page)).toBeHidden();
  const left = () => page.getByTestId("git-sync").evaluate((one) => one.getBoundingClientRect().left);
  const before = await left();

  becomes(on({ kind: "files", files: 1, commits: 1 }, { askedAt: at(2) }));
  await expect(press(page).locator("svg")).toBeVisible();
  await expect(value(page)).toBeHidden();
  expect(await left(), "the presses moved").toBe(before);
  await press(page).click();
  await expect(panel(page)).toBeVisible();
});

test("which agents it sees stands in the panel, and beside the switch while sessions are not read", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const { rust } = await pullsOn(page, on({ kind: "current" }, { askedAt: at(1) }));
  await openGit(page);
  await press(page).click();
  await expect(panel(page)).toContainText("it sees Claude Code alone");
  await page.addInitScript(() => localStorage.setItem("atlas.workStatus.sessionListRead", "off"));
  await page.reload();
  await press(page).click();
  await expect(panel(page)).toContainText("it does not see Claude Code at work");
  rust.now = AUTO_PULL_OFF;
  await page.reload();
  await toggle(page).hover();
  await expect(page.getByRole("tooltip"), "said before it is pressed").toContainText("it does not see Claude Code at work");
});

test("a check that has not reached origin is said as one, and never as up to date", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const { becomes } = await pullsOn(page, on({ kind: "checking", before: { kind: "current" } }, { askedAt: at(12) }));
  await openGit(page);
  await expect(value(page)).toHaveText("Checking origin");
  await press(page).click();
  await expect(panel(page)).toContainText("Checking origin");
  await expect(panel(page)).toContainText("Last checked at");
  await expect(panel(page)).not.toContainText("up to date");
  becomes(on({ kind: "checking", before: { kind: "files", files: 1, commits: 2 } }, { askedAt: at(12) }));
  await expect(panel(page), "what holds it back stays said").toContainText("Waiting for 1 uncommitted file");
});

test("beside a chat of any width the switch ends whole within the page", async ({ page }) => {
  await page.setViewportSize({ width: 1200, height: 800 });
  await pullsOn(page, on({ kind: "current" }));
  await openGit(page);
  // Pages of 800 to 940: about 840 the sidebar's band still kept the width of the list.
  for (const width of [860, 900, 916, 930, 1000]) {
    await page.setViewportSize({ width, height: 800 });
    await expect.poll(() => page.evaluate(() => {
      const ends = [...document.querySelectorAll('[data-testid="git-auto-pull"], [data-testid="git-auto-pull"] *')].map((part) => part.getBoundingClientRect().right);
      return Math.max(...ends) <= document.querySelector('[data-testid="git-page"]')!.getBoundingClientRect().right;
    }), `a window of ${width}`).toBe(true);
  }
});
