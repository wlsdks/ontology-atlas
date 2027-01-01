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
    branchLike("docs/done", at(310)),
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
  await installGitBridge(page, { status: { branch: answers.refs?.head.kind === "branch" ? answers.refs.head.name : "fix/one", ahead: 0, behind: 0 } });
  await answerRepository(page, {
    changes: [{ ...recordedChanges("nothing changed"), head: at(1) }], commits: past(1, "here"), ownName: "Me", refs: REFS,
    histories: { [at(100)]: past(100, "over there"), [at(300)]: past(300, "held"), [at(400)]: past(400, "tagged"), [at(2)]: past(2, "main") },
    past: { defaultBranch: "main", against: "main", commits: { "fix/one": 2, [LONG]: 119, "docs/held": 0, "docs/done": 0, "feat/part-1": 4 }, likelyKept: [] },
    forks: { [at(1)]: forkLike({ commits: 2, hash: at(3) }), [at(100)]: forkLike({ commits: 19, changedFiles: 7, hash: at(102) }), [at(400)]: forkLike({ commits: 0, hash: null }), [at(300)]: forkLike({ commits: 3, hash: null, changedFiles: null }) },
    opened: [commitLike(at(900), { subject: "WIP", paths: manyRows(2).map((row) => ({ path: row.path, oldPath: null, change: "modified", added: 1, removed: 0, secret: false })) } as never)],
    ...answers,
  });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor({ timeout: 60_000 });
}

const head = (page: Page) => page.getByTestId("git-place-head");
const band = (page: Page) => page.getByTestId("git-side").getByTestId("git-band");
/** As it is drawn; the panel holds the same words once more for a screen reader. */
const hint = (page: Page) => page.locator('.atlas-tooltip > [data-testid="git-side-hint"]');
const commitRow = (page: Page) => page.getByTestId("git-commit-row");

test.afterEach(async ({ page }) => {
  expect(await page.locator("body").innerHTML()).not.toContain("atlasGit.");
});

test("a press on another branch reads its commits, and Git is asked to change nothing", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page);
  // On arrival the checked-out branch, Changes and History are in sight.
  await expect(band(page)).toContainText("fix/one");
  for (const key of ["changes", "history"]) await expect(sideRow(page, key)).toBeInViewport({ ratio: 1 });
  await expect(sideRow(page, "history")).toHaveAttribute("aria-current", "true");
  await sideRow(page, `branch:${LONG}`).click();
  await expect(head(page)).toContainText("19 commits are not in main");
  await expect(commitRow(page)).toHaveCount(3);
  await commitRow(page).nth(1).locator("[data-row-index]").click();
  await expect(page.getByTestId("git-commit-heading")).toContainText("over there 2");

  // The map and back: the branch and its commit are as they were.
  await page.getByTestId("app-nav-rail-item-map").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("map-navigation-kept"), "the picture of the screen that left").toHaveCount(0);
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
  await sideRow(page, "branches/elsewhere").click();
  await sideRow(page, "branch:docs/held").click();
  await expect(head(page)).toContainText("Can't switch: open in the worktree held");
  await expect(head(page)).toContainText("3 commits with no link to main");
  await page.mouse.move(1_200, 500);
  await sideRow(page, "branch:docs/held").hover();
  await expect(hint(page), "the hint names the worktree").toHaveText("docs/heldOpen in the worktree held");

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
  await expect(sideRow(page, "submodule:lib/fonts").getByRole("button"), "nothing opens it").toHaveCount(0);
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
  await expect(sideRow(page, "branch:main")).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(head(page)).toContainText("main");
  await expect(sideRow(page, "branch:main")).toBeFocused();

  const find = page.getByTestId("git-side-find");
  await find.fill("PART-1");
  await expect(page.locator('[data-side^="branch:feat/part-1"]')).toHaveCount(3);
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

/** Where every line of the sidebar and the list beside it stands. */
const placesOf = (page: Page) =>
  page.locator('[data-testid="git-side"] [data-side], [data-testid="git-commit-row"]').evaluateAll((rows) => rows.map((row) => `${row.getAttribute("data-side") ?? row.getAttribute("data-commit")} ${row.getBoundingClientRect().x} ${row.getBoundingClientRect().y}`));
const branchesIn = (page: Page) => page.locator('[data-side-list="branches"] [data-side^="branch:"]').evaluateAll((rows) => rows.map((row) => row.getAttribute("data-side")!.slice(7)));

test("the branches stand in one list until they are counted, then settle into their groups, once and without a slide", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await open(page, { pastMs: 1_500 });
  await expect(page.getByTestId("git-commit-row").first()).toBeVisible();
  const heading = page.getByTestId("git-side-heading");
  const merged = sideRow(page, "branches/merged");
  await expect(sideRow(page, "branch:feat/part-1")).toBeVisible();
  await expect(heading).toHaveCount(0);
  await expect(merged).toHaveCount(0);
  // Until then the line under the name says which branch it follows.
  await expect(page.getByTestId("git-band-facts")).toHaveText(/^origin\//);
  const first = await placesOf(page);
  // Every place a line is drawn at, from here on.
  await page.evaluate(() => {
    const seen: string[] = [];
    (window as unknown as { __drawn: string[] }).__drawn = seen;
    const look = () => {
      const now = [...document.querySelectorAll('[data-testid="git-side"] [data-side]')].map((row) => `${row.getAttribute("data-side")} ${row.getBoundingClientRect().y}`).join("|");
      if (seen.at(-1) !== now) seen.push(now);
      requestAnimationFrame(look);
    };
    look();
  });
  await expect(heading).toHaveText("Not merged yet13");
  await expect(merged).toHaveText("Merged1");
  await expect(sideRow(page, "branch:feat/part-1")).toContainText("4 commits");
  await expect(page.getByTestId("git-band-facts")).toHaveText("2 commits are not in main");
  const last = await placesOf(page);
  expect(last).not.toEqual(first);
  expect(await page.evaluate(() => (window as unknown as { __drawn: string[] }).__drawn.length), "before and after, nothing between").toBe(2);
  await sideRow(page, "branch:feat/part-1").hover();
  await expect(hint(page), "a name that stands whole has nothing more to say").toHaveCount(0);
});

const day = (name: string, n: number, more: Parameters<typeof branchLike>[2] = {}) => branchLike(name, at(n + 1_000), { committedAt: new Date(Date.UTC(2026, 11, 1) - n * 3_600_000).toISOString(), ...more });
/** Sixty branches: the checked-out one, `trunk`, 55 that it does not hold and three that it does. */
const MANY = refsWith({
  ...REFS,
  branches: [day("feat/here", 30, { isCurrent: true }), day("trunk", 40), ...Array.from({ length: 55 }, (_, i) => day(`feat/open-${i}`, i)), ...Array.from({ length: 3 }, (_, i) => day(`fix/done-${i}`, i))],
  head: { kind: "branch", name: "feat/here", hash: at(1_030) },
});
const MANY_PAST = { defaultBranch: "trunk", against: "origin/trunk", commits: Object.fromEntries(MANY.branches.filter(({ name }) => name !== "trunk").map(({ name }) => [name, name.startsWith("fix/") ? 0 : 3])), likelyKept: [] };

for (const [width, height] of [[1728, 1085], [1040, 720]] as const)
  test(`band, places, branches and foot stand in that order, and the foot stays in view whatever is unfolded (${width})`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page, { refs: MANY, past: MANY_PAST });
    if (width === 1040) await page.getByTestId("git-side-open").click();
    await expect(page.getByTestId("git-side-heading")).toHaveText("Not merged yet55");
    const foot = ["remotes", "tags", "stashes", "worktrees", "submodules"];
    const parts = () =>
      page.evaluate(() => ["git-band", "git-side-well", "git-side-foot"].map((id) => document.querySelector(`[data-testid="${id}"]`)!).toSpliced(1, 0, document.querySelector('[data-side-list="places"]')!).map((part) => [part.getBoundingClientRect().top, part.getBoundingClientRect().bottom]));
    const areApart = async () => {
      const edges = (await parts()).flat();
      expect(edges, "one part ends before the next begins").toEqual([...edges].sort((a, b) => a - b));
      for (const key of foot) await expect(sideRow(page, key), key).toBeInViewport({ ratio: 1 });
    };
    await areApart();
    const drawn = (await branchesIn(page)).filter((name) => !name?.startsWith("fix/"));
    expect(drawn).toEqual(["trunk", ...Array.from({ length: 10 }, (_, i) => `feat/open-${i}`)].slice(0, drawn.length));
    await sideRow(page, "branches/more").click();
    await areApart();
    for (const key of ["tags", "stashes", "worktrees"]) await sideRow(page, key).click();
    await areApart();
    const tags = page.locator('[data-side-list="tags"]');
    await tags.evaluate((list) => list.scrollTo({ top: list.scrollHeight }));
    await expect(sideRow(page, "tag:v2.128.0")).toBeInViewport();
    await areApart();
  });

test("the checked-out branch stands in the band and in no row, and the picker opens from one place at every width", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const made = new Date(Date.now() - 20_000).toISOString();
  await open(page, { refs: { ...MANY, branches: MANY.branches.map((branch) => (branch.name === "feat/open-0" ? { ...branch, committedAt: made } : branch)) }, past: MANY_PAST });
  const press = page.getByTestId("git-branch-press");
  await expect(sideRow(page, "branches/more")).toBeVisible();
  await expect(sideRow(page, "branch:feat/here")).toHaveCount(0);
  await expect(press).toHaveCount(1);
  await expect(band(page).getByTestId("git-branch-press")).toBeVisible();
  await press.click();
  await expect(page.getByTestId("git-branch-list")).toBeVisible();
  await expect(sideRow(page, "branch:feat/open-0").locator("[data-side-commits]")).toHaveAttribute("title", /now$/);
  await expect(page.locator('[data-branch="feat/open-0"]'), "in the words of the list").toContainText(/now$/);
  // The ticked one opens its own commits, which History holds.
  await page.getByRole("option", { name: "feat/here" }).click();
  await expect(head(page)).toContainText("feat/here");
  await expect(sideRow(page, "history")).toHaveAttribute("aria-current", "true");

  await page.getByTestId("git-side-fold").click();
  await expect(press).toHaveCount(1);
  await expect(page.getByTestId("git-bar").getByTestId("git-branch-press")).toContainText("feat/here");
  await page.setViewportSize({ width: 1040, height: 720 });
  await expect(press).toHaveCount(1);
  await page.getByTestId("git-side-open").click();
  await expect(press, "over the list its own band opens it").toHaveCount(1);
  await expect(band(page).getByTestId("git-branch-press")).toContainText("feat/here");
});

test("a search lists what it finds flat, out of every fold, and the arrows walk every part from top to bottom", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await open(page, { refs: MANY, past: MANY_PAST });
  const find = page.getByTestId("git-side-find");
  await find.fill("e-2");
  await expect(page.getByTestId("git-side-heading")).toHaveCount(0);
  await expect(page.locator('[data-side-list="branches"] [data-side]')).toHaveCount(1);
  await expect(sideRow(page, "branch:fix/done-2")).toBeVisible();
  await find.fill("open-5");
  // One of them stands among the first ten and four in the fold.
  expect(await branchesIn(page)).toEqual(["feat/open-5", "feat/open-50", "feat/open-51", "feat/open-52", "feat/open-53", "feat/open-54"]);
  await find.press("Escape");

  await sideRow(page, "changes").focus();
  const walked: string[] = [];
  for (let step = 0; step < 40; step += 1) {
    const key = await page.evaluate(() => document.activeElement?.closest("[data-side]")?.getAttribute("data-side") ?? "");
    if (walked.at(-1) === key) break;
    walked.push(key);
    await page.keyboard.press("ArrowDown");
  }
  expect(walked).toEqual(["changes", "history", "ontology", "branches", "branch:trunk", ...Array.from({ length: 10 }, (_, i) => `branch:feat/open-${i}`), "branches/more", "branches/merged", ...[0, 1, 2].map((i) => `branch:fix/done-${i}`), "remotes", "tags", "stashes", "worktrees", "submodules"]);
  await page.keyboard.press("Home");
  await expect(sideRow(page, "changes")).toBeFocused();
});

test("no branch leaves from under a moving pointer, and a name that is cut is whole in its hint", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const held = branchLike(LONG, at(100));
  await open(page, { pastMs: 1_500, refs: { ...REFS, branches: [REFS.branches[0]!, branchLike("main", at(2)), held, ...REFS.branches.filter(({ name }) => name.startsWith("feat/part"))] } });
  const row = sideRow(page, "branch:feat/part-3");
  await expect(row).toBeVisible();
  const stood = (await row.boundingBox())!;
  let step = 0;
  const factsWhileMoving = async () => {
    await page.mouse.move(stood.x + 80 + ((step += 1) % 40), stood.y + 10);
    return page.getByTestId("git-band-facts").textContent();
  };
  await expect.poll(factsWhileMoving, { intervals: [50] }).toContain("not in main");
  await factsWhileMoving();
  expect([await page.getByTestId("git-side-heading").count(), await row.boundingBox()]).toEqual([0, stood]);
  await page.mouse.move(1_200, 500);
  await expect(page.getByTestId("git-side-heading")).toHaveCount(1);

  const long = sideRow(page, `branch:${LONG}`);
  const gap = await long.locator("[data-name-start]").evaluate((start) => {
    const { right } = start.getBoundingClientRect();
    return { cut: start.scrollWidth > start.clientWidth, after: start.nextElementSibling!.getBoundingClientRect().left - right, spare: start.parentElement!.getBoundingClientRect().right - start.nextElementSibling!.getBoundingClientRect().right };
  });
  expect(gap.cut).toBe(true);
  expect(gap.after).toBeLessThan(0.5);
  expect(gap.spare, "no more than a character of the room is left").toBeLessThan(16);
  await page.keyboard.press("Tab");
  await sideRow(page, "branch:main").focus();
  await page.keyboard.press("ArrowDown");
  await expect(long).toBeFocused();
  await expect(hint(page)).toContainText(LONG);
});

test("on no branch the band names the commit and says so", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await installGitBridge(page, { status: { branch: "HEAD", detached: true, upstream: null, ahead: null, behind: null, headShortHash: "f3e793f" } });
  await answerRepository(page, { changes: [recordedChanges("nothing changed")], refs: { ...MANY, head: { kind: "detached", hash: at(7) }, branches: MANY.branches.map((branch) => ({ ...branch, isCurrent: false })) }, past: MANY_PAST });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(band(page)).toContainText("f3e793fOn one commit, not on a branch");
  await expect(sideRow(page, "branches")).toContainText("60");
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
    await expect(sideRow(page, "branches/more")).toBeVisible();
    const read = await page.evaluate(() => {
      const over = [...document.querySelectorAll("[data-side-beside]")].filter((beside) => beside.previousElementSibling!.getBoundingClientRect().right > beside.getBoundingClientRect().left + 0.5);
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
  await expect(page.getByTestId("git-side-open"), "the press that brings the sidebar back keeps its place").toBeVisible();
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

/** Where the sidebar and what stands beside it are in each frame from a press until all is still. */
const lefts = (page: Page, press: string) =>
  page.evaluate(async (press) => {
    const leftOf = (selector: string) => document.querySelector(selector)?.getBoundingClientRect().left ?? null;
    const frames: { side: number | null; beside: number }[] = [];
    document.querySelector<HTMLElement>(`[data-testid="${press}"]`)!.click();
    const from = performance.now();
    while (performance.now() - from < 600) {
      await new Promise(requestAnimationFrame);
      frames.push({ side: leftOf('[data-testid="git-side"]'), beside: leftOf('[data-side-glides]:not([data-testid="git-bar"] *)')! });
    }
    return frames;
  }, press);
const between = (values: (number | null)[], low: number, high: number) => values.filter((value) => value !== null && value > low + 1 && value < high - 1).length;

test("the page slides over the sidebar as it folds and opens, and in a small window the sidebar slides itself", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1728, height: 1085 });
  await open(page);
  await expect(commitRow(page).first()).toBeVisible();
  const width = await page.getByTestId("git-side").evaluate((side) => side.getBoundingClientRect().width);

  const folding = await lefts(page, "git-side-fold");
  const start = folding.at(-1)!.beside;
  expect(folding.at(-1)!.side, "it is gone once the page lies over its place").toBeNull();
  expect(folding.find(({ beside }) => beside < start + width - 1)?.side, "it stands still under the page").toBe(start);
  expect(between(folding.map(({ beside }) => beside), start, start + width)).toBeGreaterThan(2);

  const opening = await lefts(page, "git-side-open");
  expect(between(opening.map(({ beside }) => beside), start, start + width)).toBeGreaterThan(2);
  expect(opening.at(-1)).toEqual({ side: start, beside: start + width });

  await page.setViewportSize({ width: 1200, height: 800 });
  await expect(page.getByTestId("git-side")).toHaveCount(0);
  const over = await lefts(page, "git-side-open");
  expect(between(over.map(({ side }) => side), start - width, start)).toBeGreaterThan(2);
  expect(over.at(-1)).toEqual({ side: start, beside: start });
  const away = await lefts(page, "git-side-fold");
  expect(between(away.map(({ side }) => side), start - width, start)).toBeGreaterThan(2);
  expect(away.at(-1)).toEqual({ side: null, beside: start });
});

test("a sidebar on its way out of a small window takes the second press, and stands again where the page widens meanwhile", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.setViewportSize({ width: 1200, height: 800 });
  await open(page);
  const start = (await page.getByTestId("git-page").boundingBox())!.x;
  await page.getByTestId("git-side-open").click();
  await expect(page.getByTestId("git-side")).toBeVisible();
  const under = await page.evaluate(async (left) => {
    const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    at("git-side-fold").click();
    await new Promise(requestAnimationFrame);
    const hit = document.elementFromPoint(left + 120, 300)?.closest("[data-testid]")?.getAttribute("data-testid");
    // As a window made larger before the slide has ended.
    at("git-page").style.width = "1400px";
    return hit;
  }, start);
  expect(under, "no row of the list takes it").toBe("git-side-leaving");
  await expect(page.getByTestId("git-side-leaving")).toHaveCount(0);
  const stands = await page.getByTestId("git-side").evaluate(async (side) => {
    await Promise.allSettled(side.getAnimations().map((animation) => animation.finished));
    return side.getBoundingClientRect().x;
  });
  expect(stands, "the end of the slide holds it nowhere").toBe(start);
  await page.getByTestId("git-side-fold").click();
  await expect(page.getByTestId("git-side")).toHaveCount(0);
});
