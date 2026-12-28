import { expect, test, type Page } from "@playwright/test";

import { branchLike, forkLike, refsWith } from "../../helpers/repository-refs";
import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { gitActs, goToPlace, installGitBridge, sideRow } from "./git-bridge";
import { answerRepository, changesWith, commitLike, manyRows, recordedChanges, type RepositoryAnswers } from "./repository-answers";

/** The sidebar of Git: everything the repository names, and what a press on a name reads without a file moving. */

const at = (n: number) => String(n).padStart(40, "0");
const past = (first: number, words: string, count = 3) =>
  Array.from({ length: count }, (_, i) => ({
    hash: at(first + i), shortHash: at(first + i).slice(-8), subject: `fix(shop): ${words} ${i + 1}`, author: "Me", isoTime: new Date(Date.UTC(2026, 11, 20, 9) - i * 60_000).toISOString(),
    merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [],
  }));
const LONG = "feat/say-what-each-of-the-forty-files-of-a-merge-is-2026-12-28";
const REFS = refsWith({
  head: { kind: "branch", name: "fix/one", hash: at(1) },
  branches: [
    branchLike("fix/one", at(1), { isCurrent: true, upstream: { kind: "held", name: "origin/main", apart: { ahead: 1, behind: 1_204 } } }),
    branchLike("main", at(2)),
    branchLike(LONG, at(100), { upstream: { kind: "held", name: "origin/main", apart: { ahead: 128, behind: 340 } } }),
    ...Array.from({ length: 12 }, (_, i) => branchLike(`feat/part-${i}`, at(200 + i))),
    branchLike("docs/held", at(300), { openIn: "/work/held", openInWorktreeId: "held" }),
  ],
  remotes: [{ name: "origin", branches: [{ name: "main", hash: at(2), subject: "a change", committedAt: null }], leftOut: 0 }],
  tags: Array.from({ length: 129 }, (_, i) => ({ name: `v2.${i}.0`, hash: at(400 + i), madeAt: null })),
  stashes: [{ hash: at(900), message: "keep the draft", isNamed: true, branch: "fix/one", madeAt: "2026-12-20T09:00:00.000Z" }],
  worktrees: [
    { id: "main", path: "/work/here", folderName: "here", branch: "fix/one", hash: at(1), isThis: true, isMissing: false },
    { id: "held", path: "/work/held", folderName: "held", branch: "docs/held", hash: at(300), isThis: false, isMissing: false },
  ],
  submodules: [{ path: "lib/fonts", hash: "abcdef1".padEnd(40, "0") }],
});

async function open(page: Page, answers: Partial<RepositoryAnswers> = {}): Promise<void> {
  await installGitBridge(page, { status: { branch: "fix/one", ahead: 1, behind: 0 } });
  await answerRepository(page, {
    changes: [{ ...recordedChanges("nothing changed"), head: at(1) }], commits: past(1, "here"), ownName: "Me", refs: REFS,
    histories: { [at(100)]: past(100, "over there"), [at(300)]: past(300, "held"), [at(400)]: past(400, "tagged"), [at(2)]: past(2, "main") },
    past: { defaultBranch: "main", against: "main", commits: { "fix/one": 2, [LONG]: 119, "docs/held": 0, "feat/part-1": 4 } },
    forks: { [at(1)]: forkLike({ commits: 2, hash: at(3) }), [at(100)]: forkLike({ commits: 19, changedFiles: 7, hash: at(102) }), [at(400)]: forkLike({ commits: 0, hash: null }), [at(300)]: forkLike({ commits: 3, hash: null, changedFiles: null }) },
    opened: [commitLike(at(900), { subject: "WIP", paths: manyRows(2).map((row) => ({ path: row.path, oldPath: null, change: "modified", added: 1, removed: 0, secret: false })) } as never)],
    ...answers,
  });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor({ timeout: 60_000 });
}

const head = (page: Page) => page.getByTestId("git-place-head");
const commitRow = (page: Page) => page.getByTestId("git-commit-row");

test.afterEach(async ({ page }) => {
  expect(await page.locator("body").innerHTML()).not.toContain("atlasGit.");
});

test("a press on another branch reads its commits, and Git is asked to change nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page);
  // On arrival the checked-out branch, Changes and History are in sight.
  for (const key of ["changes", "history", "branch:fix/one"]) await expect(sideRow(page, key)).toBeInViewport({ ratio: 1 });
  await expect(sideRow(page, "history")).toHaveAttribute("aria-current", "true");
  await sideRow(page, "branches/feat").click();
  await sideRow(page, `branch:${LONG}`).click();
  await expect(head(page)).toContainText("19 commits are not in main");
  await expect(commitRow(page)).toHaveCount(3);
  await commitRow(page).nth(1).getByRole("button").click();
  await expect(page.getByTestId("git-commit-heading")).toContainText("over there 2");

  // The map and back: the branch, its folder and its commit are as they were.
  await page.getByTestId("app-nav-rail-item-map").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(sideRow(page, `branch:${LONG}`)).toHaveAttribute("aria-current", "true");
  await expect(page.getByTestId("git-commit-heading")).toContainText("over there 2");
  // Back is the place before.
  await sideRow(page, "history").click();
  await expect(commitRow(page).first()).toContainText("here 1");
  await page.goBack();
  await expect(head(page)).toContainText("19 commits are not in main");
  expect(await gitActs(page)).toEqual([]);
});

test("a branch another folder has open, a tag, a stash, a worktree and a submodule each say what they are", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page);
  await sideRow(page, "branch:docs/held").click();
  await expect(head(page)).toContainText("Can't switch: open in another worktree");
  await expect(head(page)).toContainText("3 commits with no link to main");
  await expect(sideRow(page, "branch:docs/held").locator("[title]"), "the hover text names the worktree").toHaveAttribute("title", /^docs\/held\nOpen in the worktree held/);

  await sideRow(page, "branches").click();
  await sideRow(page, "tags").click();
  await sideRow(page, "tag:v2.0.0").click();
  await expect(head(page)).toContainText("All its commits are in main");
  await expect(commitRow(page).first()).toContainText("tagged 1");
  await sideRow(page, "tags").click();

  await sideRow(page, "stashes").click();
  await sideRow(page, `stash:${at(900)}`).click();
  await expect(head(page)).toContainText("keep the draft");
  await expect(head(page)).toContainText("from fix/one");
  await expect(page.getByTestId("git-stash-files").locator("[data-row-index]")).toHaveCount(2);
  await expect(page.getByTestId("git-lines").locator("[data-pane-file]").first()).toBeVisible();

  await sideRow(page, "worktrees").click();
  await sideRow(page, "worktree:/work/held").click();
  await expect(head(page)).toContainText("held");
  await expect(page.getByTestId("git-place-facts")).toHaveText("docs/held");
  await sideRow(page, "submodules").click();
  await expect(page.locator('[data-side="submodule:lib/fonts"]')).toContainText("abcdef1");
  await expect(sideRow(page, "submodule:lib/fonts"), "nothing opens it").toHaveCount(0);
  expect(await gitActs(page)).toEqual([]);
});

test("the sidebar is one stop: arrows move, Right and Left unfold and fold, Enter opens, and typing finds", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page);
  await sideRow(page, "history").focus();
  for (let step = 0; step < 2; step += 1) await page.keyboard.press("ArrowDown");
  await expect(sideRow(page, "branches")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(sideRow(page, "branches")).toHaveAttribute("aria-expanded", "false");
  await page.keyboard.press("ArrowRight");
  await expect(sideRow(page, "branches")).toHaveAttribute("aria-expanded", "true");
  await page.keyboard.press("ArrowRight");
  await expect(sideRow(page, "branch:fix/one")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(head(page)).toContainText("main");
  await expect(sideRow(page, "branch:main")).toBeFocused();

  const find = page.getByTestId("git-side-find");
  await find.fill("PART-1");
  await expect(page.locator('[data-side^="branch:feat/part-1"]')).toHaveCount(3);
  await expect(sideRow(page, "tags"), "a section of no match is away").toHaveCount(0);
  await find.press("Enter");
  await expect(head(page)).toContainText("feat/part-1");
  await find.fill("no such name");
  await expect(page.getByRole("status").filter({ hasText: "No match" })).toBeVisible();
  await find.press("Escape");
  await expect(find).toHaveValue("");
});

test("in a small window the sidebar comes over the list on a press and goes with the next choice", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await open(page);
  const side = page.getByTestId("git-side");
  const opener = page.getByTestId("git-side-open");
  await expect(side).toHaveCount(0);
  const list = (await page.getByTestId("git-column").boundingBox())!;
  await opener.click();
  await expect(side).toBeVisible();
  expect((await page.getByTestId("git-column").boundingBox())!, "nothing under it moves").toEqual(list);
  await page.keyboard.press("Escape");
  await expect(side).toHaveCount(0);
  await expect(opener).toBeFocused();
  await opener.click();
  await page.mouse.click(900, 500);
  await expect(side).toHaveCount(0);
  await goToPlace(page, "branch:main");
  await expect(side).toHaveCount(0);
  await expect(head(page)).toContainText("main");
});

test("the names stand before their numbers, and none moves when they arrive", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page, { pastMs: 1_500 });
  const current = sideRow(page, "branch:fix/one");
  await sideRow(page, "branches/feat").click();
  await expect(sideRow(page, "branch:feat/part-1")).toBeVisible();
  const places = () => page.locator('[data-testid="git-side"] [data-side], [data-testid="git-commit-row"]').evaluateAll((rows) => rows.map((row) => {
    const name = row.querySelector("[title]") ?? row;
    const { x, y, width } = name.getBoundingClientRect();
    return `${row.getAttribute("data-side") ?? row.getAttribute("data-commit")} ${x} ${y} ${width}`;
  }));
  await expect(page.getByTestId("git-commit-row").first()).toBeVisible();
  await expect(current.locator("[data-side-count]")).toHaveText("");
  const before = await places();
  await expect(current.locator("[data-side-count]")).toContainText("2");
  await expect(page.getByTestId("git-place-head")).toHaveCount(0);
  expect(await places()).toEqual(before);
  // Only what follows another branch says how far behind it is, right after its name.
  await expect(current.locator("[data-side-behind]")).toHaveText("1204↓");
  await expect(sideRow(page, "branch:main").locator("[data-side-count]")).toHaveText("");
  await expect(sideRow(page, "branches")).toContainText("Not in main");
  await expect(sideRow(page, "branch:feat/part-1").locator("[data-side-count]")).toContainText("4");
  await expect(sideRow(page, "branch:feat/part-1").locator("[data-side-behind]")).toHaveCount(0);
});

test("a line parts the branch's own commits from those main holds too, and a search has none", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page);
  const cut = page.getByTestId("git-cut");
  await expect(cut).toHaveText("Everything below is in main");
  await expect(page.locator('[data-testid="git-commit-row"][data-own]')).toHaveCount(2);
  const [last, line, shared] = [(await commitRow(page).nth(1).boundingBox())!, (await cut.boundingBox())!, (await commitRow(page).nth(2).boundingBox())!];
  expect([last.y + last.height <= line.y + 0.5, line.y + line.height <= shared.y + 0.5]).toEqual([true, true]);
  await page.getByTestId("git-commit-search").fill("here");
  await expect(cut).toHaveCount(0);
  await expect(commitRow(page)).toHaveCount(3);
});

for (const [width, height] of [[1040, 720], [1512, 945], [1728, 1085], [1920, 1050]] as const)
  test(`no press of the title bar is cut and no name lies over its number (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, { changes: [changesWith(manyRows(1_204))] });
    if (width === 1040) await page.getByTestId("git-side-open").click();
    await sideRow(page, "branches/feat").click();
    const read = await page.evaluate(() => {
      const over = [...document.querySelectorAll("[data-side-beside], [data-side-count]")].filter((beside) => beside.previousElementSibling!.getBoundingClientRect().right > beside.getBoundingClientRect().left + 0.5);
      const cut = [...document.querySelectorAll('[data-page-header-bar] button')].filter((press) => press.getClientRects().length > 0 && (press.scrollWidth > press.clientWidth + 1 || press.getBoundingClientRect().right > innerWidth));
      return { over: over.map((each) => each.parentElement!.textContent), cut: cut.map((each) => each.textContent), wide: document.documentElement.scrollWidth - innerWidth };
    });
    expect(read).toEqual({ over: [], cut: [], wide: 0 });
  });

test("in a small window the search lies folded in its icon, opens over the name, and Escape leads back to the icon", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await open(page);
  const line = page.getByTestId("git-head-line");
  const icon = page.getByTestId("git-commit-search-open");
  const field = page.getByTestId("git-commit-search");
  await expect(line).toContainText("History");
  const first = (await commitRow(page).first().boundingBox())!;
  await icon.click();
  await expect(field).toBeFocused();
  await expect(page.getByTestId("git-side-open"), "nothing under the search takes the keyboard").toBeHidden();
  expect((await commitRow(page).first().boundingBox())!, "opening it moves no row").toEqual(first);
  await field.fill("here");
  await expect(commitRow(page)).toHaveCount(3);
  await field.press("Escape");
  await expect(icon).toBeFocused();
  await expect(field).toHaveCount(0);
  await expect(line).toBeVisible();
  await expect(page.getByTestId("git-cut")).toHaveCount(1);
  await goToPlace(page, "changes");
  await expect(line).toContainText("Changes");
  await expect(icon).toHaveCount(0);
});

test("the divider before Fetch goes where New branch goes, and stands alone in no window", async ({ page }) => {
  const divider = page.getByTestId("git-sync").locator("[data-chrome-divider]");
  await page.setViewportSize({ width: 1040, height: 720 });
  await open(page);
  await expect(page.getByTestId("git-sync").getByRole("button", { name: /^Fetch/ })).toBeVisible();
  await expect(page.getByTestId("git-new-branch")).toBeHidden();
  await expect(divider).toBeHidden();
  await page.setViewportSize({ width: 1512, height: 945 });
  await expect(page.getByTestId("git-new-branch")).toBeVisible();
  await expect(divider).toBeVisible();
});
