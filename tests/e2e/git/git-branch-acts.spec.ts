import { expect, test, type Page } from "@playwright/test";

import type { BranchRefusal } from "../../../src/shared/contract/branch-acts";
import type { ListedRefs } from "../../../src/shared/contract/git-history";
import { branchLike, forkLike, refsWith } from "../../helpers/repository-refs";
import { CAN_SET_ASIDE } from "../../../src/widgets/git-repository/model/set-aside";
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
    remotes: [{ name: "origin", branches: [{ name: "main", hash: at(20), committedAt: null }, { name: "feat/theirs", hash: at(50), committedAt: null }], leftOut: 0 }],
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
const line = (page: Page) => page.getByTestId("git-answer");

/** The presses that make a stash are off until one can be made without a risk; the constant brings these back. */
const makesAStash = () => test.skip(!CAN_SET_ASIDE, "no press makes a stash now");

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
  await goToPlace(page, "branch:fix/one");
  await expect(head(page)).toContainText("Back.");
});

test("with uncommitted files a switch asks once, naming them all, and brings them or puts them aside", async ({ page }) => {
  makesAStash();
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
  await expect(head(page)).toContainText("Back, with your 7 files as they were.");
  await expect(sideRow(page, "stashes")).toContainText("1");
  expect(pressed.map(({ act, input }) => ("changes" in input ? `${act} ${String(input.changes)}` : act))).toEqual(["branch_switch bring", "branch_switch bring", "branch_switch stash", "branch_switch bring", "stash_return"]);
});

test("a file in the way is named: a stash is all that is offered, and nothing where no stash keeps it", async ({ page }) => {
  makesAStash();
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
  makesAStash();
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
  makesAStash();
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
  makesAStash();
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
  makesAStash();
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
  await expect(page.getByRole("textbox", { name: "Name of the new branch" })).toHaveValue("feat/none-such");
});

test("New branch takes a name, says beside the field why one cannot be had, and starts from a tag too", async ({ page }) => {
  const { pressed, refuse } = await open(page, { rows: manyRows(2) });
  const form = page.getByTestId("git-new-branch-form");
  await page.getByTestId("git-new-branch").click();
  await expect(form).toContainText("Starts from fix/one. Your 2 uncommitted files come along.");
  await page.keyboard.type("main");
  refuse("branch_create", { kind: "name-taken", branch: "main" });
  await page.keyboard.press("Enter");
  await expect(form.getByRole("alert")).toContainText("This branch already exists: main");
  await page.keyboard.type("-next");
  await page.keyboard.press("Enter");
  await expect(form).toHaveCount(0);
  await expect(branchPress(page)).toContainText("main-next");
  await expect(head(page)).toContainText("Switched, with your 2 files.");

  await goToPlace(page, "tags");
  await sideRow(page, "tag:v2.17.0").click();
  await head(page).getByTestId("git-branch-from").click();
  await expect(form).toContainText("Starts from v2.17.0.");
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
  makesAStash();
  await open(page, { rows: manyRows(3) });
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await question(page).getByRole("radio", { name: /Stash/ }).click();
  await question(page).getByTestId("git-switch-go").click();
  const said = "Switched. Your 3 files are in Stashes.";
  await expect(head(page)).toContainText(said);
  await expect(head(page)).toContainText("Going back takes them out too.");
  await expect(sideRow(page, "branch:main"), "the checked-out branch is in sight").toBeInViewport();
  const stood = await topsOf(page);
  await sideRow(page, "branches/docs").click();
  await page.getByTestId("git-column").getByRole("button", { name: /main 1/ }).click();
  await expect(head(page)).toContainText(said);
  expect(await topsOf(page), "an opened commit moves no row").toEqual(stood);
  for (const elsewhere of ["branch:docs/guide", "changes", "history"]) {
    await goToPlace(page, elsewhere);
    await goToPlace(page, "branch:main");
    await expect(head(page)).toContainText(said);
    expect(await topsOf(page), `back from ${elsewhere}`).toEqual(stood);
  }
  await page.getByTestId("app-nav-rail-item-map").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await goToPlace(page, "branch:main");
  await page.getByTestId("git-answer-press").click();
  await expect(head(page)).toContainText("Back, with your 3 files as they were.");
});

test("a question that is left and a refused act keep the way back of the one before", async ({ page }) => {
  const { refuse, rows } = await open(page);
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await expect(head(page)).toContainText("Switched.");
  await rows(manyRows(2));
  await sideRow(page, "branches/docs").click();
  await goToPlace(page, "branch:docs/guide");
  await head(page).getByTestId("git-switch").click();
  await page.keyboard.press("Escape");
  refuse("branch_switch", { kind: "locked", file: ".git/index.lock" });
  await head(page).getByTestId("git-switch").click();
  await question(page).getByTestId("git-switch-go").click();
  await expect(line(page)).toContainText(".git/index.lock");
  await goToPlace(page, "branch:main");
  await expect(page.getByTestId("git-answer-press")).toHaveText("Go back");
});

test("files that came back are told in the row over them, and none of them moves for it", async ({ page }) => {
  makesAStash();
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
  makesAStash();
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

test("with uncommitted files and no stash to make, a switch offers to bring them, and says what to commit where that cannot be", async ({ page }) => {
  test.skip(CAN_SET_ASIDE, "a stash is offered again");
  const { pressed, refuse } = await open(page, { rows: manyRows(3) });
  await expect(page.getByTestId("git-new-branch")).toBeVisible();
  await expect(page.getByTestId("git-stash-press")).toHaveCount(0);
  await goToPlace(page, "branch:main");
  await head(page).getByTestId("git-switch").click();
  await expect(question(page)).toContainText("Bring your 3 uncommitted files?");
  await expect(question(page).getByRole("radio")).toHaveCount(0);
  refuse("branch_switch", { kind: "in-way", changed: ["src/taken.ts"], new: [], ignored: [] });
  await question(page).getByTestId("git-switch-go").click();
  await expect(question(page)).toContainText("Commit it first");
  expect(await namedFiles(page)).toEqual(["src/taken.ts"]);
  await expect(question(page)).not.toContainText(/stash/i);
  await expect(question(page).getByTestId("git-switch-go")).toHaveCount(0);
  await expect(question(page).getByRole("button", { name: "Close" }), "the one press, before the files over it").toBeFocused();
  await question(page).getByRole("button", { name: "Close" }).click();
  expect(pressed).toEqual([]);
  await head(page).getByTestId("git-switch").click();
  await question(page).getByTestId("git-switch-go").click();
  await expect(head(page)).toContainText("Switched, with your 3 files.");
});

test("a file that holds a switch back opens in Changes from its row, and one that Git ignores is only named", async ({ page }) => {
  test.skip(CAN_SET_ASIDE, "a stash is offered again");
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
  await question(page).getByRole("button", { name: path, exact: true }).click();
  await expect(question(page)).toHaveCount(0);
  await expect(page.locator(`[data-path="${path}"] [data-row-index]`)).toHaveAttribute("aria-current", "true");
});
