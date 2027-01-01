import { expect, test, type Page } from "@playwright/test";

import type { BranchRefusal } from "../../../src/shared/contract/branch-acts";
import type { ListedRefs } from "../../../src/shared/contract/git-history";
import { branchLike, forkLike, refsWith } from "../../helpers/repository-refs";
import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { actingRepository, type ActingRepository } from "./acting-repository";
import { goToPlace, sideRow } from "./git-bridge";
import { manyRows } from "./repository-answers";

/** Branch, Switch, Stash, Pop and Delete: how many presses each takes, what is asked first, and that a refusal is said in its own words. */

const at = (n: number) => String(n).padStart(40, "0");
const past = (first: number, words: string) =>
  Array.from({ length: 3 }, (_, i) => ({
    hash: at(first + i), shortHash: at(first + i).slice(-8), subject: `feat(git): ${words} ${i}`, author: "Me", isoTime: "2026-12-28T03:00:00.000Z",
    merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [],
  }));
const refs = (): ListedRefs =>
  refsWith({
    head: { kind: "branch", name: "fix/one", hash: at(1) },
    branches: [
      branchLike("fix/one", at(1), { isCurrent: true }),
      branchLike("main", at(20), { committedAt: "2026-12-27T09:00:00.000Z" }),
      branchLike("docs/guide", at(30), { committedAt: "2026-12-26T09:00:00.000Z" }),
      branchLike("docs/held", at(40), { openIn: "/work/held", openInWorktreeId: "held" }),
    ],
    remotes: [{ name: "origin", branches: [{ name: "main", hash: at(20), subject: "a change", committedAt: null }, { name: "feat/theirs", hash: at(50), subject: "a change", committedAt: null }], leftOut: 0 }],
    tags: [{ name: "v2.17.0", hash: at(60), madeAt: null }],
    stashes: [{ hash: at(900), message: "keep the draft", isNamed: true, branch: "fix/one", madeAt: "2026-12-20T09:00:00.000Z" }],
    worktrees: [
      { id: "main", path: "/work/here", folderName: "here", branch: "fix/one", hash: at(1), isThis: true, isMissing: false },
      { id: "held", path: "/work/held", folderName: "held", branch: "docs/held", hash: at(40), isThis: false, isMissing: false },
    ],
  });

async function open(page: Page, more: Partial<Parameters<typeof actingRepository>[1]> = {}): Promise<ActingRepository> {
  const repository = await actingRepository(page, {
    refs: refs(), commits: past(1, "here"), ownName: "Me",
    histories: { [at(20)]: past(20, "main"), [at(30)]: past(30, "guide"), [at(40)]: past(40, "held"), [at(50)]: past(50, "theirs"), [at(60)]: past(60, "tagged") },
    forks: { [at(30)]: forkLike() },
    ...more,
  });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor({ timeout: 60_000 });
  await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
  return repository;
}

const head = (page: Page) => page.getByTestId("git-place-head");
const popped = (page: Page) => page.getByTestId("git-popped");
const question = (page: Page) => page.getByTestId("git-switch-question");
/** The files a question names, by their paths. */
const namedFiles = (page: Page) => question(page).getByRole("listitem").evaluateAll((rows) => rows.map((row) => row.getAttribute("title")));
const branchPress = (page: Page) => page.getByTestId("git-branch-press");
const finder = (page: Page) => page.getByTestId("git-branch-list");
/** The checked-out branch has no row: its commits open from the list of branches. */
const openOwnBranch = async (page: Page) => {
  await branchPress(page).click();
  await finder(page).getByRole("option").first().click();
};
const line = (page: Page) => page.getByTestId("git-answer");

test.beforeEach(({ page }) => page.setViewportSize({ width: 1512, height: 945 }));
test.afterEach(async ({ page }) => {
  expect(await page.locator("body").innerHTML()).not.toContain("atlasGit.");
});

test("with nothing uncommitted a switch is two presses from History, and Go back is one", async ({ page }) => {
  const { pressed } = await open(page);
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await expect(head(page)).toContainText("Switched.");
  await expect(head(page)).toContainText("You were on fix/one.");
  await expect(branchPress(page)).toContainText("main");
  expect(pressed.map(({ act, input }) => [act, input])).toEqual([["branch_switch", { vaultPath: expect.any(String), to: { kind: "local", branch: "main" }, changes: "bring", seen: { branch: "fix/one", head: at(1) } }]]);
  const back = page.getByTestId("git-answer-press");
  await expect(back, "the press that began it is gone, so the keyboard goes on here").toBeFocused();
  await back.click();
  await expect(head(page)).toContainText("Back.");
  await expect(branchPress(page)).toContainText("fix/one");
  // They stand until Git does something else, wherever the person goes meanwhile.
  await goToPlace(page, "branch:main");
  await openOwnBranch(page);
  await expect(head(page)).toContainText("Back.");
});

test("with uncommitted files a switch asks once, naming them all, and brings them or puts them aside", async ({ page }) => {
  const { pressed } = await open(page, { rows: manyRows(7) });
  await goToPlace(page, "branch:main");
  await expect(head(page)).toContainText("First you choose what happens to your 7 uncommitted files");
  await head(page).getByTestId("git-switch").click();
  await expect(question(page)).toContainText("What about your 7 uncommitted files?");
  await expect(question(page).getByRole("listitem")).toHaveCount(7);
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  expect(pressed, "Escape changes nothing").toEqual([]);

  await head(page).getByTestId("git-switch").click();
  await question(page).getByTestId("git-switch-go").click();
  await expect(head(page)).toContainText("Switched, with your 7 files.");
  await page.getByTestId("git-answer-press").click();
  await expect(head(page)).toContainText("Back, with your 7 files as they were.");

  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await question(page).getByRole("radio", { name: /Stash/ }).click();
  await question(page).getByRole("button", { name: "Stash and switch" }).click();
  await expect(head(page)).toContainText("Switched. Your 7 files are in Stashes.");
  await expect(sideRow(page, "stashes")).toContainText("2");
  await page.getByTestId("git-answer-press").click();
  await expect(head(page), "out of a stash nobody can tell that a file is as it was").toContainText("Back. Your 7 files are back too.");
  await expect(sideRow(page, "stashes")).toContainText("1");
  expect(pressed.map(({ act, input }) => ("changes" in input ? `${act} ${String(input.changes)}` : act))).toEqual(["branch_switch bring", "branch_switch bring", "branch_switch stash", "branch_switch bring", "stash_return"]);
});

test("a file in the way is named: a stash is all that is offered, and nothing where no stash keeps it", async ({ page }) => {
  const { pressed, refuse } = await open(page, { rows: manyRows(2) });
  const inWay = (more: Partial<Extract<BranchRefusal, { kind: "in-way" }>>): BranchRefusal => ({ kind: "in-way", changed: [], new: [], ignored: [], ...more });
  const ask = async (why: BranchRefusal) => {
    refuse("branch_switch", why);
    await goToPlace(page, "branch:main");
    await head(page).getByTestId("git-switch").click();
    await question(page).getByTestId("git-switch-go").click();
  };
  await ask(inWay({ changed: ["src/taken.ts"] }));
  await expect(question(page)).toContainText("1 file is in the way");
  expect(await namedFiles(page)).toEqual(["src/taken.ts"]);
  await expect(question(page).getByRole("radio")).toHaveCount(0);

  // The stash would not keep it either: nothing is left to press but Close.
  refuse("branch_switch", { kind: "not-stashable", files: ["src/taken.ts"], because: "hidden-edit" });
  await question(page).getByRole("button", { name: "Stash and switch" }).click();
  await expect(question(page)).toContainText("a stash would not keep it exactly");
  await expect(question(page).getByTestId("git-switch-go")).toHaveCount(0);
  await question(page).getByRole("button", { name: "Close" }).click();

  await ask(inWay({ ignored: [".env.local"] }));
  await expect(question(page)).toContainText("which Git ignores");
  await expect(question(page).getByRole("button")).toHaveText(["Close"]);
  await question(page).getByRole("button", { name: "Close" }).click();
  expect(pressed).toEqual([]);
});

test("where a stash would not keep a file as it is, bringing it along is all that is offered", async ({ page }) => {
  const { pressed, refuse } = await open(page, { rows: manyRows(2) });
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await question(page).getByRole("radio", { name: /Stash/ }).click();
  refuse("branch_switch", { kind: "not-stashable", files: ["src/odd.ts"], because: "hidden-edit" });
  await question(page).getByTestId("git-switch-go").click();
  await expect(question(page)).toContainText("This time the files have to come along");
  await question(page).getByRole("button", { name: "Bring them and switch" }).click();
  await expect(head(page)).toContainText("Switched, with your 2 files.");
  expect(pressed).toHaveLength(1);
});

test("a stash whose switch did not follow is opened by name, with Pop", async ({ page }) => {
  const { endSwitch } = await open(page, { rows: manyRows(2) });
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await question(page).getByRole("radio", { name: /Stash/ }).click();
  endSwitch((stash) => ({ kind: "only-stashed", stash: stash!, left: [], because: { kind: "locked", file: ".git/index.lock" } }));
  await question(page).getByTestId("git-switch-go").click();
  await expect(head(page)).toContainText("2 stashed files");
  await expect(head(page)).toContainText("All 2 are in this stash.");
  await expect(head(page)).toContainText("The switch did not happen.");
  await expect(head(page)).toContainText("You are still on fix/one.");
  await expect(head(page)).toContainText("Another Git was writing: .git/index.lock");
  await expect(branchPress(page)).toContainText("fix/one");
  await head(page).getByTestId("git-pop").click();
  await expect(popped(page)).toHaveText("2 files are back.");
});

test("an agent at work in this folder holds Switch, Stash and Pop back; one in another folder holds nothing back", async ({ page }) => {
  await page.clock.install();
  const { pressed, agents } = await open(page, { rows: manyRows(1) });
  await agents([{ state: "working", worktreeId: "main" }]);
  await page.clock.runFor(2_500);
  await goToPlace(page, "branch:main");
  await expect(head(page)).toContainText("An agent is working in this folder.");
  await head(page).getByTestId("git-switch").click({ force: true });
  await page.getByTestId("git-stash-press").click({ force: true });
  await expect(page.getByTestId("git-bar-told")).toHaveText(/An agent is working in this folder/);
  await goToPlace(page, "stashes");
  await sideRow(page, `stash:${at(900)}`).click();
  await head(page).getByTestId("git-pop").click({ force: true });
  await expect(question(page)).toHaveCount(0);
  expect(pressed).toEqual([]);

  await agents([{ state: "working", worktreeId: "held" }, { state: "waiting", worktreeId: "held" }]);
  await page.clock.runFor(2_500);
  await goToPlace(page, "branch:main");
  await expect(head(page)).not.toContainText("An agent");
  await head(page).getByTestId("git-switch").click();
  await question(page).getByTestId("git-switch-go").click();
  await expect(head(page)).toContainText("Switched, with your 1 file.");
});

test("an agent that is open here is named in the question, also with nothing uncommitted", async ({ page }) => {
  await page.clock.install();
  const { agents } = await open(page);
  await agents([{ state: "open", worktreeId: "main" }]);
  await page.clock.runFor(2_500);
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await expect(question(page)).toContainText("Switch to main?");
  await expect(page.getByTestId("git-switch-agent")).toContainText("An agent is open in this folder.");
  await question(page).getByTestId("git-switch-go").click();
  await expect(branchPress(page)).toContainText("main");
});

test("Stash, Pop, Stash again, Delete and Put back each open what they made and say it there", async ({ page }) => {
  const { pressed } = await open(page, { rows: manyRows(3) });
  await page.getByTestId("git-stash-press").click();
  await expect(head(page)).toContainText("3 stashed files");
  await expect(head(page).getByTestId("git-pop")).toBeEnabled();
  await expect(sideRow(page, "changes")).not.toContainText("3");
  await head(page).getByTestId("git-pop").click();
  await expect(popped(page)).toHaveText("3 files are back.");
  await page.getByTestId("git-answer-press").click();
  await expect(head(page)).toContainText("3 stashed files");

  await head(page).getByTestId("git-drop").click();
  await expect(head(page)).toContainText("You can put it back until you close Atlas.");
  await expect(head(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(head(page).getByTestId("git-drop")).toBeFocused();
  await head(page).getByTestId("git-drop").click();
  await head(page).getByTestId("git-drop-yes").click();
  await expect(head(page)).toContainText("Stash deleted.");
  // Elsewhere and back: it can still be put back.
  await goToPlace(page, "history");
  await page.locator('[data-side^="stash:"]').filter({ hasText: "Put back" }).getByRole("button").click();
  await head(page).getByRole("button", { name: "Put back" }).click();
  await expect(head(page)).toContainText("Put back.");
  expect(pressed.map(({ act }) => act)).toEqual(["stash_make", "stash_return", "stash_make", "stash_drop", "stash_restore"]);
});

test("the branch's name opens the list: typing narrows it, Enter switches or opens one held elsewhere, Escape returns", async ({ page }) => {
  const { pressed } = await open(page);
  await branchPress(page).click();
  await expect(finder(page).getByRole("option")).toHaveText([/fix\/one/, /main/, /docs\/guide/, /docs\/held.*held/]);
  await page.keyboard.press("Escape");
  await expect(finder(page)).toHaveCount(0);
  await expect(branchPress(page)).toBeFocused();
  await branchPress(page).click();
  await page.keyboard.type("held");
  await page.keyboard.press("Enter");
  await expect(head(page)).toContainText("docs/held");
  expect(pressed).toEqual([]);
  await branchPress(page).click();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(branchPress(page)).toContainText("docs/guide");
  await expect(head(page)).toContainText("Switched.");
  await branchPress(page).click();
  await page.keyboard.type("feat/none-such");
  await expect(page.getByTestId("git-finder-new")).toHaveText("New branchfeat/none-such");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Name of the new branch" })).toHaveValue("none-such");
  await expect(page.getByTestId("git-new-branch-prefix")).toHaveText("feat/");
});

test("New branch takes a name, says beside the field why one cannot be had, and starts from a tag too", async ({ page }) => {
  const { pressed, refuse } = await open(page, { rows: manyRows(2) });
  const form = page.getByTestId("git-new-branch-form");
  await page.getByTestId("git-new-branch").click();
  await expect(form).toContainText("Your 2 uncommitted files come along");
  await expect(form.getByTestId("git-new-branch-start")).toHaveText("fix/one");
  // The repository's own branches begin with this; Backspace takes it away.
  await expect(form.getByTestId("git-new-branch-prefix")).toHaveText("docs/");
  await page.keyboard.press("Backspace");
  await page.keyboard.type("main");
  await expect(form.getByRole("alert")).toContainText("This branch already exists: main");
  await expect(form.getByTestId("git-new-branch-create")).toBeDisabled();
  await page.keyboard.type(" next");
  await expect(form.getByRole("textbox")).toHaveValue("main-next");
  refuse("branch_create", { kind: "name-not-allowed", name: "main-next" });
  await page.keyboard.press("Enter");
  await expect(form.getByRole("alert")).toContainText("Git does not allow");
  await page.keyboard.press("Enter");
  await expect(form).toHaveCount(0);
  await expect(branchPress(page)).toContainText("main-next");
  await expect(head(page)).toContainText("Created and switched, with your 2 files.");

  await goToPlace(page, "tags");
  await sideRow(page, "tag:v2.17.0").click();
  await head(page).getByTestId("git-branch-from").click();
  await expect(form).toContainText("v2.17.0");
  await expect(form.getByTestId("git-new-branch-worktree"), "a worktree starts from a branch").toHaveCount(0);
  await page.keyboard.type("fix/old");
  await page.keyboard.press("Enter");
  await question(page).getByTestId("git-switch-go").click();
  await expect(branchPress(page)).toContainText("fix/old");
  expect(pressed.map(({ input }) => ("start" in input ? input.start : null))).toEqual([{ kind: "here" }, { kind: "at", commit: at(60), changes: "bring" }]);
});

test("a remote's branch is made here by Switch, and a refusal of one is said on the line under the bar", async ({ page }) => {
  const { refuse, pressed } = await open(page);
  await sideRow(page, "remotes").click();
  await sideRow(page, "remote:origin/feat/theirs").click();
  await expect(head(page)).toContainText("Switch makes a branch of this name in this folder");
  refuse("branch_switch", { kind: "locked", file: ".git/index.lock" });
  await head(page).getByTestId("git-switch").click();
  await expect(line(page)).toContainText("Another Git is writing here: .git/index.lock.");
  await head(page).getByTestId("git-switch").click();
  await expect(branchPress(page)).toContainText("feat/theirs");
  expect(pressed.map(({ input }) => ("to" in input ? input.to : null))).toEqual([{ kind: "remote", remote: "origin", branch: "feat/theirs" }]);
});

test("a branch another folder has open leads to its agent's work instead of Switch", async ({ page }) => {
  await page.clock.install();
  const { agents } = await open(page);
  await agents([{ state: "working", worktreeId: "held" }]);
  await page.clock.runFor(2_500);
  await branchPress(page).click();
  await page.keyboard.type("held");
  await page.keyboard.press("Enter");
  await expect(head(page).getByTestId("git-switch")).toHaveCount(0);
  await expect(head(page).getByTestId("git-open-work")).toHaveText("See it in Work");
  await agents([{ state: "waiting", worktreeId: "held" }]);
  await page.clock.runFor(2_500);
  await head(page).getByRole("button", { name: "Go and answer" }).click();
  await expect(page.getByTestId("git-page")).toHaveCount(0);
});

/** Where each row of the list beside the page stands. */
const topsOf = (page: Page) => page.locator('#git-side ~ * [data-row-index]').evaluateAll((rows) => rows.map((row) => Math.round(row.getBoundingClientRect().top * 10) / 10));

test("the way back outlives a commit, another branch and Changes, and stands where it stood", async ({ page }) => {
  await open(page, { rows: manyRows(3) });
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await question(page).getByRole("radio", { name: /Stash/ }).click();
  await question(page).getByTestId("git-switch-go").click();
  const said = "Switched. Your 3 files are in Stashes.";
  await expect(head(page)).toContainText(said);
  await expect(head(page)).toContainText("Going back takes them out too.");
  await expect(page.getByTestId("git-band"), "the checked-out branch is in sight").toContainText("main");
  const stood = await topsOf(page);
  await page.getByTestId("git-column").getByRole("button", { name: /main 1/ }).click();
  await expect(head(page)).toContainText(said);
  expect(await topsOf(page), "an opened commit moves no row").toEqual(stood);
  for (const elsewhere of ["branch:docs/guide", "changes", "history"]) {
    await goToPlace(page, elsewhere);
    await openOwnBranch(page);
    await expect(head(page)).toContainText(said);
    expect(await topsOf(page), `back from ${elsewhere}`).toEqual(stood);
  }
  await page.getByTestId("app-nav-rail-item-map").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await openOwnBranch(page);
  await page.getByTestId("git-answer-press").click();
  await expect(head(page)).toContainText("Back. Your 3 files are back too.");
});

test("a question that is left and a refused act keep the way back of the one before", async ({ page }) => {
  const { refuse, rows } = await open(page);
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await expect(head(page)).toContainText("Switched.");
  await rows(manyRows(2));
  await goToPlace(page, "branch:docs/guide");
  await head(page).getByTestId("git-switch").click();
  await page.keyboard.press("Escape");
  await head(page).getByTestId("git-switch").click();
  await expect(question(page)).toBeVisible();
  // The answer is looked at anew, whatever was seen before the question.
  refuse("branch_switch", { kind: "locked", file: ".git/index.lock" });
  await question(page).getByTestId("git-switch-go").click();
  await expect(line(page)).toContainText(".git/index.lock");
  await openOwnBranch(page);
  await expect(page.getByTestId("git-answer-press")).toHaveText("Go back");
});

test("files that came back are told in the row over them, and none of them moves for it", async ({ page }) => {
  await open(page, { rows: manyRows(3) });
  await goToPlace(page, "changes");
  const stood = await topsOf(page);
  await page.getByTestId("git-stash-press").click();
  await head(page).getByTestId("git-pop").click();
  await expect(popped(page)).toHaveText("3 files are back.");
  expect(await topsOf(page)).toEqual(stood);
  await goToPlace(page, "history");
  await goToPlace(page, "changes");
  await expect(popped(page)).toHaveText("3 files are back.");
});

test("a commit left on no branch keeps a row under the checked-out one until a branch is made at it", async ({ page }) => {
  const { endSwitch } = await open(page);
  endSwitch(() => ({ kind: "switched", branch: "main", stash: null, isHookLeftOut: false, leftCommit: at(60), notWritten: [] }));
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await expect(head(page)).toContainText("The commit you left is kept.");
  await goToPlace(page, "history");
  await sideRow(page, `left:${at(60)}`).click();
  await expect(head(page)).toContainText("the commit you left");
  await head(page).getByTestId("git-branch-from").click();
  await page.keyboard.type("fix/kept");
  await page.keyboard.press("Enter");
  await expect(branchPress(page)).toContainText("fix/kept");
  await expect(sideRow(page, `left:${at(60)}`)).toHaveCount(0);
});

test("files saved during the press stop the switch: they are named, and it is asked anew or the first one is read", async ({ page }) => {
  const { refuse } = await open(page, { rows: manyRows(3) });
  const path = manyRows(3)[1]!.path;
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await question(page).getByRole("radio", { name: /Stash/ }).click();
  refuse("branch_switch", { kind: "being-written", files: [path] });
  await question(page).getByTestId("git-switch-go").click();
  await expect(question(page)).toContainText("All 3 uncommitted files are still here.");
  expect(await namedFiles(page)).toEqual([path]);
  await question(page).getByTestId("git-switch-again").click();
  await expect(question(page)).toContainText("What about your 3 uncommitted files?");
  await expect(question(page).getByRole("radio", { checked: true })).toBeFocused();
  refuse("branch_switch", { kind: "being-written", files: [path] });
  await question(page).getByTestId("git-switch-go").click();
  await question(page).getByTestId("git-see-files").click();
  await expect(question(page)).toHaveCount(0);
  await expect(page.locator(`[data-path="${path}"] [data-row-index]`)).toHaveAttribute("aria-current", "true");
});

test("a file that holds a switch back opens in Changes from its row, and one that Git ignores is only named", async ({ page }) => {
  const { refuse } = await open(page, { rows: manyRows(3) });
  const path = manyRows(3)[1]!.path;
  const askWith = async (files: { changed: string[]; ignored: string[] }) => {
    await goToPlace(page, "branch:main");
    await head(page).getByTestId("git-switch").click();
    refuse("branch_switch", { kind: "in-way", new: [], ...files });
    await question(page).getByTestId("git-switch-go").click();
  };
  await askWith({ changed: [], ignored: [".env.local"] });
  await expect(question(page)).toContainText("which Git ignores");
  await expect(question(page).getByRole("button")).toHaveText(["Close"]);
  await question(page).getByRole("button", { name: "Close" }).click();
  await askWith({ changed: [path], ignored: [] });
  refuse("branch_switch", { kind: "not-stashable", files: [path], because: "hidden-edit" });
  await question(page).getByRole("button", { name: "Stash and switch" }).click();
  await expect(question(page).getByRole("button", { name: "Close" }), "the one press, before the files over it").toBeFocused();
  await question(page).getByRole("button", { name: path, exact: true }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(page.locator(`[data-path="${path}"] [data-row-index]`)).toHaveAttribute("aria-current", "true");
});

const found = (page: Page) => page.getByTestId("git-found-aside");
const foundLines = (page: Page) => found(page).getByRole("listitem");

/** A press on Git before its page has gone would be no coming back. */
async function leaveAndComeBack(page: Page) {
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("git-page")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor();
}

test("what a stash cut off by a crash left is told once after a start, whatever place is open, until it is closed", async ({ page }) => {
  let looks = 0;
  await open(page, {
    aside: () => {
      looks += 1;
      return { back: ["src/a.ts", "src/b.ts", "src/c.ts", "src/d.ts", "src/e.ts", "src/f.ts", "src/g.ts"], beside: ["notes (from a stash).md"], kept: [".atlas-set-aside/1/kept/old.ts"], stashes: [at(900)] };
    },
  });
  await expect(foundLines(page)).toHaveText([
    "Back in place: src/a.ts, src/b.ts, src/c.ts, src/d.ts, src/e.ts and 2 more",
    "Something else has their place, so they stand beside it as: notes (from a stash).md",
    "Not put back yet, kept here: .atlas-set-aside/1/kept/old.ts",
    "The changes are in Stashes too.",
  ]);
  await expect(found(page), "no press of the person's waits for another").not.toContainText("Press again");
  await found(page).getByRole("button", { name: "Show the stash" }).click();
  await expect(head(page)).toContainText("keep the draft");
  await leaveAndComeBack(page);
  await expect(found(page)).toBeVisible();
  // A stash that is gone holds nothing any more.
  await head(page).getByTestId("git-drop").click();
  await head(page).getByTestId("git-drop-yes").click();
  await expect(foundLines(page)).toHaveCount(3);
  await expect(found(page).getByRole("button", { name: "Show the stash" })).toHaveCount(0);
  await found(page).getByRole("button", { name: "Close" }).click();
  await expect(found(page)).toHaveCount(0);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await leaveAndComeBack(page);
  await expect(found(page)).toHaveCount(0);
  expect(looks).toBe(1);
});

test("after a Pull that failed, the edits and texts it kept are named until the person closes it", async ({ page }) => {
  const kept = [{ name: "notes/plan.md", heldBy: "/work/here/.git/atlas-second-names-1-0/0", isNote: false }, { name: "", heldBy: "/work/here/.git/atlas-second-names-1-0/1", isNote: false }];
  await open(page, { git: { status: { behind: 1 }, pull: { answer: { ok: false, failed: "local-changes", stashes: [at(900)], kept } } } });
  const notice = page.getByTestId("git-pull-notice");
  await page.getByTestId("git-pull").click();
  await expect(notice.getByRole("heading")).toHaveText("The pull did not go through");
  await expect(notice.getByRole("listitem")).toHaveText(["Your uncommitted changes are in Stashes.", `${kept[0]!.name}${kept[0]!.heldBy}`, `Only this file tells which file it was${kept[1]!.heldBy}`]);
  await expect(notice.locator('[data-part="reason"]'), "why it failed, in the one notice there is").not.toBeEmpty();
  await expect(line(page)).toHaveCount(0);
  await leaveAndComeBack(page);
  await notice.getByRole("button", { name: "Show the stash" }).click();
  await expect(head(page)).toContainText("keep the draft");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
  await leaveAndComeBack(page);
  await expect(notice).toHaveCount(0);
});

test("a press held up by what it found says so, and the same press again goes on", async ({ page }) => {
  const { refuse, pressed } = await open(page, { rows: manyRows(3) });
  refuse("stash_make", { kind: "found-aside", found: { back: [], beside: [], kept: [], stashes: [at(900)] } });
  await page.getByTestId("git-stash-press").click();
  await expect(foundLines(page)).toHaveText(["All the changes are in Stashes."]);
  await expect(found(page)).toContainText("Press again to go on.");
  await expect(line(page), "it is told once").toHaveCount(0);
  expect(pressed).toEqual([]);
  await page.getByTestId("git-stash-press").click();
  await expect(head(page)).toContainText("3 stashed files");
  await expect(found(page)).not.toContainText("Press again");
  await expect(foundLines(page)).toHaveText(["All the changes are in Stashes."]);
});

test("another Atlas at work and a lock that cannot be used are said in their own words", async ({ page }) => {
  const { fail } = await open(page, { rows: manyRows(1) });
  fail("stash_make", "act-busy");
  await page.getByTestId("git-stash-press").click();
  await expect(line(page)).toHaveText("Another Stash or Switch is at work in this repository. Nothing was changed. Try again once it ends.");
  fail("stash_make", "set-aside-lock-unusable");
  await page.getByTestId("git-stash-press").click();
  await expect(line(page)).toContainText("Remove that file and try again.");
});

test("files that a Pop may have written with other bytes are named, and without a list nothing is promised", async ({ page }) => {
  const { endPop } = await open(page, { rows: manyRows(3) });
  const notes = page.getByTestId("git-popped-notes");
  await page.getByTestId("git-stash-press").click();
  endPop({ rewritten: ["src/crlf.bat", "docs/photo.psd"] });
  await head(page).getByTestId("git-pop").click();
  await expect(popped(page)).toHaveText("3 files are back.");
  await expect(notes).toHaveText("The rules for line ends or filters changed, so these files may have other bytes than before: src/crlf.bat, docs/photo.psd");
  await page.getByTestId("git-answer-press").click();
  endPop({ rewritten: null, kept: "not-dropped" });
  await head(page).getByTestId("git-pop").click();
  await expect(notes).toHaveText("All files are back. The stash could not be taken off the list and is still in Stashes.");

  // The way back takes them out of a stash too, and says the same there.
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await question(page).getByRole("radio", { name: /Stash/ }).click();
  await question(page).getByTestId("git-switch-go").click();
  endPop({ rewritten: ["src/crlf.bat"] });
  await page.getByTestId("git-answer-press").click();
  await expect(head(page)).toContainText("Back. Your 3 files are back too.");
  await expect(head(page)).toContainText("may have other bytes than before: src/crlf.bat");
});

test("the menu of a branch another worktree has open says why it cannot be switched to", async ({ page }) => {
  const { pressed } = await open(page);
  await sideRow(page, "branches/elsewhere").click();
  await page.locator('[data-side="branch:docs/held"]').click({ button: "right" });
  const item = page.getByTestId("git-menu-switch");
  await expect(item).toContainText("open in another worktree");
  await expect(item).toHaveAttribute("aria-disabled", "true");
  await item.click({ force: true });
  await expect(page.getByTestId("git-branch-menu")).toBeVisible();
  expect(pressed).toEqual([]);
});

test("New branch shows what it will do, starts from another branch on a press, and goes on in a new worktree where an agent works", async ({ page }) => {
  await page.clock.install();
  const { agents } = await open(page, { rows: manyRows(4) });
  const form = page.getByTestId("git-new-branch-form");
  await page.keyboard.press("Meta+Shift+b");
  await expect(form.getByRole("textbox")).toBeFocused();
  await expect(form).toContainText("becomes your branch");
  await expect(form).toContainText("Your 4 uncommitted files come along");
  await expect(form).toContainText("and 1 more");
  await expect(form.getByTestId("git-new-branch-create")).toBeDisabled();

  await form.getByTestId("git-new-branch-start").click();
  await page.keyboard.type("main");
  await page.keyboard.press("Enter");
  await expect(form.getByTestId("git-new-branch-start")).toHaveText("main");
  await expect(form.getByRole("textbox"), "the next Enter makes the branch").toBeFocused();
  await form.getByTestId("git-new-branch-start").click();
  await expect(form.getByRole("option", { selected: true }), "the start that was picked is the marked one").toContainText("main");
  await form.getByTestId("git-new-branch-start").click();
  await expect(form).toContainText("Next you choose what happens to your 4 uncommitted files");
  const heights = await form.locator("input, button").evaluateAll((all) => all.map((one) => one.getBoundingClientRect().height));
  expect(new Set(heights), "one height for every control of the panel").toEqual(new Set([32]));
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);

  await agents([{ state: "working", worktreeId: "main" }]);
  await page.clock.runFor(2_500);
  await page.getByTestId("git-side-new-branch").click();
  await expect(form.getByTestId("git-new-branch-wait")).toContainText("An agent is working in this folder");
  await form.getByRole("textbox").fill("apart now");
  await expect(form).toContainText("opens in a new worktree");
  await page.keyboard.press("Enter");
  await expect(form).toHaveCount(0);
  await expect(page.getByTestId("new-worktree").getByTestId("new-worktree-choose")).toContainText("docs/apart-now");
});

test("a branch that is made late leads nobody back from the screen they went to, and its answer waits on Git", async ({ page }) => {
  const { holdSwitch } = await open(page);
  let end: () => void = () => {};
  holdSwitch(new Promise<void>((resolve) => (end = resolve)));
  await page.keyboard.press("Meta+Shift+b");
  await page.getByTestId("git-new-branch-form").getByRole("textbox").fill("late");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("git-new-branch-create")).toHaveAttribute("aria-busy", "true");
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("git-page")).toHaveCount(0);
  const paths: string[] = [];
  page.on("framenavigated", (frame) => paths.push(new URL(frame.url()).pathname));
  const reads = () => page.evaluate(() => (window as unknown as { __repository: { calls: { command: string }[] } }).__repository.calls.length);
  const before = await reads();
  end();
  // The repository is read again before anybody would be led to what the act came to.
  await expect.poll(reads).toBeGreaterThan(before);
  await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => setTimeout(resolve, 300)))));
  expect(paths.filter((path) => path.includes("/git"))).toEqual([]);
  expect(new URL(page.url()).pathname).toBe("/en/topology/");
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(branchPress(page)).toContainText("docs/late");
  await openOwnBranch(page);
  await expect(head(page)).toContainText("Created and switched.");
});

test("a name with several slashes stands whole behind the beginning that is offered", async ({ page }) => {
  const { pressed } = await open(page);
  await page.keyboard.press("Meta+Shift+b");
  const form = page.getByTestId("git-new-branch-form");
  await expect(form.getByTestId("git-new-branch-prefix")).toContainText("docs/");
  await form.getByRole("textbox").pressSequentially("ui/button");
  await page.keyboard.press("Enter");
  await expect(form).toHaveCount(0);
  expect(pressed.map(({ act, input }) => [act, "name" in input && input.name])).toEqual([["branch_create", "docs/ui/button"]]);
});

test("in a narrow window what an act came to stands in view, with the way back", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await open(page, { rows: manyRows(2) });
  await expect(page.getByTestId("git-lines")).toBeVisible();
  await page.getByTestId("git-bar").getByRole("button", { name: "Stash" }).click();
  await expect(head(page).getByRole("button", { name: "Pop" })).toBeVisible();
  // A row brings its lines all the same.
  await page.getByTestId("git-stash").locator("[data-row-index]").first().click();
  await expect(page.getByTestId("git-lines")).toBeVisible();
});

test("Back closes the panel of a new branch and the list of branches, and leaves the page where it is", async ({ page }) => {
  await open(page);
  await goToPlace(page, "branch:main");
  // The mark that brought the keyboard here goes once it has.
  await expect(page).not.toHaveURL(/focus=main/);
  const address = page.url();
  await branchPress(page).click();
  await expect(finder(page)).toBeVisible();
  await page.goBack();
  await expect(finder(page)).toHaveCount(0);
  await expect(page).toHaveURL(address);
  await page.getByTestId("git-new-branch").click();
  await expect(page.getByTestId("git-new-branch-form")).toBeVisible();
  await page.goBack();
  await expect(page.getByTestId("git-new-branch-form")).toHaveCount(0);
  await expect(page).toHaveURL(address);
});

test("a cancelled question about the files gives the new branch's name back", async ({ page }) => {
  await open(page, { rows: manyRows(2) });
  await goToPlace(page, "branch:main");
  await sideRow(page, "branch:main").click({ button: "right" });
  await page.getByRole("menuitem", { name: /^New branch/ }).click();
  const form = page.getByTestId("git-new-branch-form");
  await form.getByRole("textbox").fill("docs/kept-name");
  await page.keyboard.press("Enter");
  await expect(question(page)).toBeVisible();
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await expect(form.getByRole("textbox")).toHaveValue(/kept-name$/);
  await expect(form).toContainText("main");
});
