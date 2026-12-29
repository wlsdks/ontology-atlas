import { expect, test, type Page } from "@playwright/test";

import { hashAt, treeCommit, treeWith, twigAt } from "../../helpers/branch-tree";
import { branchLike, refsWith } from "../../helpers/repository-refs";
import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { waitForAnimationsDone } from "../settle";
import { actingRepository, MERGE_COMMIT, type ActingRepository } from "./acting-repository";
import { goToPlace, sideRow } from "./git-bridge";
import { answerMerge, mergeNow, stoppedAt } from "./merge-answers";

/** Merging a branch into the checked-out one: by a drag, by the presses that stand for it, and what is there after. */

const THEIRS = "feat/theirs";
const MINE = "fix/one";
const OTHERS = Array.from({ length: 200 }, (_, i) => `feat/part-${String(i).padStart(3, "0")}`);

async function open(page: Page, { others = 6, stops = false }: { others?: number; stops?: boolean } = {}): Promise<ActingRepository> {
  const refs = refsWith({
    head: { kind: "branch", name: MINE, hash: hashAt(10) },
    branches: [
      branchLike(MINE, hashAt(10), { isCurrent: true }),
      branchLike(THEIRS, hashAt(90), { committedAt: "2026-12-28T09:00:00.000Z" }),
      branchLike("main", hashAt(601)),
      ...OTHERS.slice(0, others).map((name, i) => branchLike(name, hashAt(1000 + i))),
    ],
  });
  const trunk = Array.from({ length: Math.max(8, others) }, (_, i) => 601 + i);
  const tree = () => {
    const isIn = refs.head.hash === MERGE_COMMIT;
    return treeWith({
      checkedOut: refs.head.kind === "branch" ? refs.head.name : MINE, mine: [...(isIn ? [7] : []), 10, 11, 12], below: 4, meets: 601, trunk, more: true,
      places: [
        ...(isIn ? [] : [[{ kind: "mine" as const, hash: hashAt(12) }, [twigAt(THEIRS, 90, 7)]] as [{ kind: "mine"; hash: string }, ReturnType<typeof twigAt>[]]]),
        ...OTHERS.slice(0, others).map((name, i) => [{ kind: "trunk" as const, hash: hashAt(601 + i) }, [twigAt(name, 1000 + i)]] as [{ kind: "trunk"; hash: string }, ReturnType<typeof twigAt>[]]),
      ],
    });
  };
  const past = [10, 11, 12].map((n) => treeCommit(n));
  const repository = await actingRepository(page, { refs, tree, commits: past, ownName: "Me", histories: { [hashAt(90)]: [treeCommit(90)], [MERGE_COMMIT]: [treeCommit(7), ...past] } });
  if (stops) await answerMerge(page, { stopped: null });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor({ timeout: 60_000 });
  await goToPlace(page, "history");
  await expect(twig(page)).toBeVisible();
  await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
  return repository;
}

const twig = (page: Page, name = THEIRS) => page.locator(`[data-testid="git-tree-row"][data-branch="${name}"]`);
const target = (page: Page) => page.getByTestId("git-merge-target");
const question = (page: Page) => page.getByTestId("git-merge-question");
const place = (page: Page) => page.locator("[data-merge-drag]");
const acts = ({ pressed }: ActingRepository) => pressed.map(({ act }) => act);

type At = { x: number; y: number };
const middleOf = async (row: ReturnType<typeof twig>): Promise<At> => {
  const box = (await row.boundingBox())!;
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
};
/** Holds a row and moves it far enough to be a drag. */
async function lift(page: Page, row = twig(page)): Promise<At> {
  const at = await middleOf(row);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 30, at.y + 30, { steps: 4 });
  await expect(target(page)).toBeVisible();
  return at;
}
async function dragOver(page: Page, row = twig(page)): Promise<void> {
  await lift(page, row);
  const at = await middleOf(target(page));
  await page.mouse.move(at.x, at.y, { steps: 4 });
  await expect(target(page)).toHaveAttribute("data-over", "");
}
const dropped = async (page: Page, row = twig(page)) => {
  await dragOver(page, row);
  await page.mouse.up();
  await expect(question(page)).toBeVisible();
};
const go = (page: Page) => question(page).getByRole("button", { name: "Merge", exact: true });

test.beforeEach(({ page }) => page.setViewportSize({ width: 1512, height: 945 }));
test.afterEach(async ({ page }) => {
  expect(await page.locator("body").innerHTML()).not.toContain("atlasGit.");
});

test("a branch dragged onto the checked-out one is merged after one question, and taken back by one press", async ({ page }) => {
  const repository = await open(page);
  await page.locator(`[data-testid="git-tree-row"][data-commit="${hashAt(10)}"] [data-row-index]`).click();
  await dragOver(page);
  await expect(page.getByTestId("git-merge-plate")).toHaveText(`${THEIRS}7 commits`);
  await expect(page.getByTestId("git-merge-says")).toHaveText("Drop here to merge");
  await page.mouse.up();
  await expect(go(page)).toBeEnabled();
  expect(acts(repository), "a drop alone merges nothing").toEqual([]);
  await go(page).click();
  await expect(question(page)).toHaveCount(0);
  await expect(twig(page), "its branch is in the line now").toHaveCount(0);
  await expect(page.locator(`[data-testid="git-tree-row"][data-commit="${hashAt(10)}"] [aria-current]`), "what the person was reading stays open").toHaveCount(1);
  const said = page.getByTestId("git-tree-said");
  await expect(said).toContainText("Merged. 7 commits came in.");
  await said.getByRole("button", { name: "Undo merge" }).click();
  await expect(said).toContainText("Merge undone");
  await expect(twig(page)).toBeVisible();
  expect(repository.pressed.map(({ act, input }) => [act, input])).toEqual([
    ["branch_merge", { vaultPath: expect.any(String), from: { kind: "local", branch: THEIRS }, commit: hashAt(90), atConflict: "refuse", seen: { branch: MINE, head: hashAt(10) } }],
    ["merge_undo", { vaultPath: expect.any(String), branch: MINE, before: hashAt(10), commit: MERGE_COMMIT }],
  ]);
});

const waysOut: [string, (page: Page) => Promise<void>][] = [
  ["Escape", async (page) => page.keyboard.press("Escape")],
  ["a drop beside the target", async (page) => { await page.mouse.move(900, 700); await page.mouse.up(); }],
  ["leaving the window", async (page) => page.mouse.move(-5, 300)],
  ["another program coming in front", async (page) => page.evaluate(() => void window.dispatchEvent(new Event("blur")))],
];
for (const [name, leave] of waysOut) {
  test(`${name} ends a drag with nothing done, and the next one works`, async ({ page }) => {
    const repository = await open(page);
    await dragOver(page);
    await leave(page);
    await expect(target(page)).toHaveCount(0);
    await expect(place(page)).toHaveCount(0);
    await page.mouse.move(700, 500);
    await page.mouse.up();
    await expect(question(page)).toHaveCount(0);
    await dropped(page, sideRow(page, `branch:${THEIRS}`));
    await page.keyboard.press("Escape");
    await expect(question(page)).toHaveCount(0);
    expect(acts(repository)).toEqual([]);
  });
}

test("says Merged under the branch the merge landed on, where another program had switched", async ({ page }) => {
  const repository = await open(page);
  const other = OTHERS[0]!;
  repository.endMerge(async () => {
    await repository.switchTo(other);
    return { kind: "merged", how: "merge", before: hashAt(999), commit: hashAt(1000), elsewhere: { branch: other, head: hashAt(1000) }, files: 25, notWritten: [], kept: [] };
  });
  await dragOver(page);
  await page.mouse.up();
  await question(page).getByRole("button", { name: "Merge", exact: true }).click();
  await expect(page.getByTestId("git-merge-notice").getByRole("heading")).toHaveText(`The merge landed on another branch: ${other}`);
  await expect(page.getByTestId("git-band")).toContainText(other);
  await expect(page.getByTestId("git-tree-said")).toContainText("Merged");
  await expect(page.getByTestId("git-tree-said")).not.toContainText("came in");
  // The person goes back to the branch they saw, which got nothing.
  await goToPlace(page, `branch:${MINE}`);
  await page.getByRole("button", { name: "Switch", exact: true }).click();
  await expect(page.getByTestId("git-band")).toContainText(MINE);
  await goToPlace(page, "history");
  await expect(twig(page)).toBeVisible();
  await expect(page.getByTestId("git-tree-said")).toHaveCount(0);
});

test("names the files an undoing could not put back, through a change of place, and does not call it undone", async ({ page }) => {
  const repository = await open(page);
  repository.endUndoMerge({ kind: "undone", here: { branch: MINE, head: hashAt(10) }, notWritten: ["src/locked.ts"] });
  await dragOver(page);
  await page.mouse.up();
  await question(page).getByRole("button", { name: "Merge", exact: true }).click();
  await page.getByTestId("git-tree-said").getByRole("button", { name: "Undo merge" }).click();
  const notice = page.getByTestId("git-merge-notice");
  await expect(notice.getByRole("heading")).toHaveText("The merge is undone, but these files did not go back");
  await expect(page.getByTestId("git-merge-not-written")).toHaveText("src/locked.ts");
  await expect(page.getByTestId("git-tree-said")).toHaveCount(0);
  await goToPlace(page, "changes");
  await expect(notice).toBeVisible();
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
});

test("a press opens the row, a wheel scrolls and a shaky press is still a press", async ({ page }) => {
  await open(page, { others: 60 });
  const row = sideRow(page, `branch:${THEIRS}`);
  const at = await middleOf(row);
  await page.mouse.move(at.x, at.y);
  await page.mouse.down();
  await page.mouse.move(at.x + 2, at.y + 2);
  await expect(target(page)).toHaveCount(0);
  await page.mouse.up();
  await expect(page.getByTestId("git-place-head")).toContainText(THEIRS);
  await goToPlace(page, "history");
  const list = page.getByTestId("git-tree");
  const over = await middleOf(twig(page));
  await page.mouse.move(over.x, over.y);
  const top = (await list.boundingBox())!.y;
  await page.mouse.wheel(0, 300);
  await expect.poll(async () => (await list.boundingBox())!.y).toBeLessThan(top);
  await expect(target(page)).toHaveCount(0);
});

test("over a branch that cannot be merged the target says why before the drop, in one line of the same height", async ({ page }) => {
  const repository = await open(page);
  await lift(page);
  const height = (await target(page).boundingBox())!.height;
  await page.keyboard.press("Escape");
  await page.mouse.up();
  repository.mergeLooks({ against: { kind: "already-in", branch: THEIRS } });
  await lift(page);
  await expect(page.getByTestId("git-merge-says")).toHaveText("Its commits are all here already");
  expect((await target(page).boundingBox())!.height).toBe(height);
  await page.keyboard.press("Escape");
  await page.mouse.up();
});

test("the keyboard alone merges from the row's menu, and from the branch's page", async ({ page }) => {
  const repository = await open(page);
  const row = twig(page).locator("[data-row-index]");
  await row.focus();
  await page.keyboard.press("Shift+F10");
  const menu = page.getByRole("menu", { name: `Menu of ${THEIRS}` });
  await expect(menu.getByRole("menuitem").first()).toBeFocused();
  await expect(twig(page), "the row it is of is marked while it stands").toHaveAttribute("data-menu-open", "");
  await expect(menu.getByRole("menuitem")).toHaveText([/^Switch/, /^Merge/, /^New branch/, /^Copy hash/]);
  await expect(menu.getByRole("menuitem", { name: "Switch" })).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(menu.getByRole("menuitem", { name: /^Merge/ })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(menu).toHaveCount(0);
  await expect(page.locator("[data-menu-open]")).toHaveCount(0);
  await expect(row, "the row has the keyboard again").toBeFocused();
  await page.keyboard.press("Shift+F10");
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("Enter");
  await expect(question(page)).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);

  await goToPlace(page, `branch:${THEIRS}`);
  const press = page.getByRole("button", { name: `Merge ${THEIRS} into the current branch` });
  await press.focus();
  await page.keyboard.press("Enter");
  await expect(go(page)).toBeEnabled();
  await go(page).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("git-tree-said")).toContainText("Merged. 7 commits came in.");
  expect(acts(repository)).toEqual(["branch_merge"]);
});

test("a right click on a row opens the menu, and a press beside it closes it", async ({ page }) => {
  await open(page);
  await sideRow(page, `branch:${THEIRS}`).click({ button: "right" });
  const menu = page.getByTestId("git-branch-menu");
  await expect(menu).toBeVisible();
  await page.mouse.click(1000, 800);
  await expect(menu).toHaveCount(0);
});

test("a merge that stops at conflicts leads to the page of a stopped merge", async ({ page }) => {
  const repository = await open(page, { stops: true });
  repository.mergeLooks({ brings: { kind: "merge", files: 9, conflicts: { total: 1, names: ["src/a.ts"] }, undecided: { total: 0, names: [] } } });
  repository.endMerge(async () => {
    await mergeNow(page, { stopped: stoppedAt("every shape") });
    await repository.stopMerge();
    return { kind: "stopped", because: { kind: "conflicts", files: ["src/a.ts"] }, elsewhere: null };
  });
  await dropped(page);
  await question(page).getByRole("button", { name: "Merge and fix conflicts" }).click();
  await expect(page.getByTestId("git-stopped")).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});

test("a drag draws no list again, over 200 branches", async ({ page }, info) => {
  await open(page, { others: 200 });
  await lift(page);
  await page.evaluate(() => {
    const held = window as unknown as { __frames: number[]; __drawn: number };
    held.__frames = [];
    held.__drawn = 0;
    const watch = new MutationObserver((changes) => (held.__drawn += changes.length));
    for (const list of document.querySelectorAll('[data-testid="git-tree"], [data-testid="git-side"]')) watch.observe(list, { subtree: true, childList: true, characterData: true });
    let last = performance.now();
    const next = (now: number) => {
      held.__frames.push(now - last);
      last = now;
      requestAnimationFrame(next);
    };
    requestAnimationFrame(next);
  });
  for (const [x, y] of [[300, 120], [900, 700], [250, 60], [1200, 400], [260, 80], [700, 800]] as const) await page.mouse.move(x, y, { steps: 40 });
  const { frames, drawn } = await page.evaluate(() => {
    const held = window as unknown as { __frames: number[]; __drawn: number };
    return { frames: held.__frames.slice(1).sort((a, b) => a - b), drawn: held.__drawn };
  });
  await page.keyboard.press("Escape");
  await page.mouse.up();
  const said = `frames ${frames.length}, median ${frames[Math.floor(frames.length / 2)]?.toFixed(1)} ms, worst ${frames.at(-1)?.toFixed(1)} ms`;
  info.annotations.push({ type: "frames", description: said });
  console.log(said);
  expect(drawn, "rows drawn while the pointer moved").toBe(0);
  await waitForAnimationsDone(page.getByTestId("git-tree"));
});

test("a merge pressed in a sidebar that lies over the page takes it away, so what it came to is in view", async ({ page }) => {
  await open(page);
  await page.setViewportSize({ width: 1240, height: 800 });
  await page.getByTestId("git-side-open").click();
  await sideRow(page, `branch:${THEIRS}`).click({ button: "right" });
  await page.getByRole("menuitem", { name: /^Merge/ }).click();
  await go(page).click();
  await expect(question(page)).toHaveCount(0);
  await expect(page.getByTestId("git-side-outside")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Undo merge" })).toBeVisible();
});

test("in a narrow window the way back is whole beside the branch's name", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await open(page);
  await dropped(page);
  await go(page).click();
  const undo = page.getByTestId("git-tree-said").getByRole("button", { name: "Undo merge" });
  await expect(undo).toBeVisible();
  const [press, column] = [(await undo.boundingBox())!, (await page.getByTestId("git-column").boundingBox())!];
  expect(press.x + press.width).toBeLessThanOrEqual(column.x + column.width);
});
