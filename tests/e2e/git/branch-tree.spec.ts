import { expect, test, type Page } from "@playwright/test";

import type { DrawnTree } from "@/shared/contract/git-history";

import { hashAt, treeCommit, treeWith, twigAt } from "../../helpers/branch-tree";
import { branchLike, forkLike, refsWith } from "../../helpers/repository-refs";
import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { fakeOperations } from "../fake-operations";
import { goToPlace, installGitBridge, sideRow } from "./git-bridge";
import { answerRepository, comeBackFromTerminal, recordedChanges, type RepositoryAnswers } from "./repository-answers";

/** History without a search: every open branch beside the checked-out one's line and the default branch's. */

const LONG = "feat/say-what-each-of-the-forty-files-of-a-merge-is";
const HELD = "feat/held-by-another";
/** The commits of `main` are 601 and on, those of the checked-out branch 10 and on. */
const main = (n: number) => 600 + n;
const TREE = {
  mine: [10, 11, 12], below: 12, meets: main(3), trunk: Array.from({ length: 30 }, (_, i) => main(i + 1)), more: true,
  places: [
    [{ kind: "mine", hash: hashAt(10) }, [twigAt("feat/goes-on-from-mine", 90)]],
    [{ kind: "mine", hash: hashAt(12) }, [twigAt(LONG, 100, 12)]],
    [{ kind: "trunk", hash: hashAt(main(3)) }, [twigAt("feat/one-commit", 200)]],
    [{ kind: "trunk", hash: hashAt(main(5)) }, [twigAt("feat/p-1", 300), twigAt("feat/p-2", 301), twigAt("feat/p-3", 302)], Array.from({ length: 4 }, (_, i) => twigAt(`feat/p-${i + 4}`, 303 + i))],
  ],
  inside: [{ names: [HELD], hash: hashAt(500), holder: LONG, by: null }],
} satisfies Parameters<typeof treeWith>[0];
const run = (from: number, count: number) => Array.from({ length: count }, (_, i) => treeCommit(from + i));

/** Rust says that files of these worktrees change; the scripts before it have made what answers the page. */
async function answerChanging(page: Page, changingWorktreeIds: string[]): Promise<void> {
  await fakeOperations(page, { work_status_open_worktree: () => ({ stamp: "s", watchedSinceAt: new Date(0).toISOString(), lastChangeAt: null, changingWorktreeIds }) });
  await page.addInitScript(() => {
    const inside = (window as unknown as { __TAURI_INTERNALS__: { invoke: (command: string, args: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__;
    const next = inside.invoke.bind(inside);
    inside.invoke = (command, args) => {
      if (command === "git_agents_here") return Promise.resolve({ readSerial: 1, openWorktreeId: "main", sessions: [] });
      return /^work_status_(set|pause)_/.test(command) ? Promise.resolve(null) : next(command, args);
    };
  });
}

async function open(page: Page, tree: () => DrawnTree = () => treeWith(TREE), more: Partial<RepositoryAnswers> = {}, changing: readonly string[] = []): Promise<void> {
  await installGitBridge(page, { status: { branch: "fix/one", ahead: 1, behind: 0 } });
  await answerRepository(page, {
    changes: [{ ...recordedChanges("nothing changed"), head: hashAt(10) }], commits: run(10, 5), ownName: "Me", tree,
    refs: refsWith({ head: { kind: "branch", name: "fix/one", hash: hashAt(10) }, branches: [branchLike("fix/one", hashAt(10), { isCurrent: true }), branchLike("main", hashAt(main(1))), branchLike(HELD, hashAt(500))] }),
    treeLines: { [hashAt(100)]: run(100, 12), [hashAt(10)]: run(13, 12) },
    histories: { [hashAt(main(1))]: run(main(1), 120), [hashAt(500)]: run(500, 3) },
    forks: { [hashAt(500)]: forkLike({ commits: 3, hash: hashAt(main(3)) }) },
    ...more,
  });
  if (changing.length > 0) await answerChanging(page, [...changing]);
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor({ timeout: 60_000 });
  await goToPlace(page, "history");
  await expect(list(page)).toBeVisible();
}

const list = (page: Page) => page.getByTestId("git-tree");
const column = (page: Page) => page.getByTestId("git-column");
const twig = (page: Page, name: string) => page.locator(`[data-testid="git-tree-row"][data-branch="${name}"]`);
const rowOf = (page: Page, n: number) => page.locator(`[data-testid="git-tree-row"][data-commit="${hashAt(n)}"]`);
const press = (page: Page, n: number) => rowOf(page, n).locator("[data-row-index]");
const inner = (page: Page) => page.locator('[data-testid="git-tree-row"][data-kind="inner"]');
const focusedCommit = (page: Page) => page.evaluate(() => Number(document.activeElement?.closest<HTMLElement>("[data-commit]")?.dataset.commit));

test.afterEach(async ({ page }) => {
  expect(await page.locator("body").innerHTML()).not.toContain("atlasGit.");
});

test("the newest commit made here is the keyboard's first stop, under a branch that goes on from it, and none is open", async ({ page }) => {
  await open(page);
  const tops = await Promise.all([rowOf(page, 90), rowOf(page, 10)].map(async (row) => (await row.boundingBox())!.y));
  expect(tops[0]).toBeLessThan(tops[1]!);
  await expect(list(page).locator('[aria-current="true"]')).toHaveCount(0);
  await expect(page.getByTestId("git-commit-facts")).toHaveCount(0);
  await expect(list(page).locator('[data-row-index][tabindex="0"]')).toHaveCount(1);
  await expect(press(page, 10)).toHaveAttribute("tabindex", "0");
});

test("the list has the page to itself until a commit is opened, and again once it is closed", async ({ page }) => {
  await open(page);
  const widthOf = async () => (await column(page).boundingBox())!.width;
  const whole = await widthOf();
  await expect(rowOf(page, 10).getByTestId("git-row-hash")).toBeVisible();
  await press(page, 10).click();
  await expect(page.getByTestId("git-commit-facts")).toBeVisible();
  expect(await widthOf()).toBeLessThan(whole / 2);
  await expect(rowOf(page, 10).getByTestId("git-row-hash")).toBeHidden();
  await page.getByTestId("git-commit-close").click();
  await expect.poll(widthOf).toBe(whole);
  await expect.poll(() => focusedCommit(page)).toBe(10);
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("git-commit-facts")).toBeVisible();
  await press(page, 10).focus();
  await page.keyboard.press("Escape");
  await expect.poll(widthOf).toBe(whole);
});

test("each branch lies on a ground of its own colour from its name to its last commit", async ({ page }) => {
  await open(page);
  const ground = (top: number) => page.evaluate((y) => [...document.querySelectorAll<HTMLElement>('[data-testid="git-branch-ground"]')].find((one) => { const box = one.getBoundingClientRect(); return box.top <= y && y <= box.bottom; })?.dataset.ink ?? null, top);
  const middleOf = async (n: number) => { const box = (await press(page, n).boundingBox())!; return box.y + box.height / 2; };
  const [one, mine, trunk] = [await ground(await middleOf(90)), await ground(await middleOf(10)), await ground(await middleOf(main(1)))];
  expect(one).toMatch(/^\d$/);
  expect(mine).toBe("mine");
  expect(trunk).toBeNull();
});

test("a row says its commit, its branch in full, how many commits it opens and whether it is open", async ({ page }) => {
  await open(page);
  const row = list(page).getByRole("button", { name: `change 100 Branch ${LONG}, 12 commits`, exact: true });
  await expect(row).toHaveAttribute("aria-expanded", "false");
  await expect(twig(page, LONG).locator("[data-branch-name]")).toHaveAttribute("title", LONG);
  await expect(row).toHaveAccessibleDescription("12 commits");
  await twig(page, LONG).hover();
  await twig(page, LONG).getByTestId("git-tree-toggle").click();
  await expect(row).toHaveAttribute("aria-expanded", "true");
  await expect(inner(page)).toHaveCount(7);
  await expect(list(page).getByRole("button", { name: "change 200 Branch feat/one-commit, 1 commit", exact: true })).not.toHaveAttribute("aria-expanded");
  await expect(list(page).getByTestId("git-lanes")).toHaveAttribute("aria-hidden", "true");
});

test("arrows walk the rows, Right and Left open and close, Enter opens the commit", async ({ page }) => {
  await open(page);
  await press(page, 10).focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => focusedCommit(page)).toBe(100);
  await page.keyboard.press("ArrowRight");
  await expect(inner(page)).toHaveCount(7);
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => focusedCommit(page)).toBe(101);
  await page.keyboard.press("Enter");
  await expect(press(page, 101)).toHaveAttribute("aria-current", "true");
  await page.keyboard.press("ArrowLeft");
  await expect(inner(page)).toHaveCount(0);
  await expect.poll(() => focusedCommit(page)).toBe(100);
});

test("the row under eight commits brings the others and leaves the keyboard on the first of them", async ({ page }) => {
  await open(page);
  await press(page, 100).focus();
  await page.keyboard.press("ArrowRight");
  const more = list(page).getByRole("button", { name: "Show 4 more commits", exact: true });
  await more.focus();
  await page.keyboard.press("Enter");
  await expect(inner(page)).toHaveCount(11);
  await expect.poll(() => focusedCommit(page)).toBe(108);
});

test("commits of the checked-out line and folded branches come with a press", async ({ page }) => {
  await open(page);
  await list(page).getByRole("button", { name: "Show 12 more commits" }).click();
  await expect(rowOf(page, 24)).toBeVisible();
  await column(page).evaluate((el) => el.scrollTo(0, el.scrollHeight / 4));
  await list(page).getByRole("button", { name: "Show 4 more branches" }).click();
  await expect(twig(page, "feat/p-7")).toBeVisible();
});

test("leaving and coming back finds the opened branch, the open commit and the place in the list", async ({ page }) => {
  await open(page);
  await press(page, 100).focus();
  await page.keyboard.press("ArrowRight");
  await press(page, 102).click();
  await column(page).evaluate((el) => el.scrollTo(0, 300));
  const place = await rowOf(page, main(5)).boundingBox();
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(list(page)).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(list(page)).toBeVisible();
  await expect.poll(() => column(page).evaluate((el) => el.scrollTop)).toBe(300);
  expect((await rowOf(page, main(5)).boundingBox())!.y).toBeCloseTo(place!.y, 0);
  await column(page).evaluate((el) => el.scrollTo(0, 0));
  await expect(press(page, 102)).toHaveAttribute("aria-current", "true");
  await expect(inner(page)).toHaveCount(7);
});

test("a new branch above does not move the row being read", async ({ page }) => {
  let tree = treeWith(TREE);
  await open(page, () => tree);
  await column(page).evaluate((el) => el.scrollTo(0, 500));
  const before = await rowOf(page, main(8)).boundingBox();
  tree = treeWith({ ...TREE, places: [[{ kind: "mine", hash: hashAt(11) }, [twigAt("feat/new", 400)]], ...TREE.places] });
  await comeBackFromTerminal(page);
  await expect.poll(() => column(page).evaluate((el) => el.scrollTop)).toBe(556);
  expect((await rowOf(page, main(8)).boundingBox())!.y).toBeCloseTo(before!.y, 0);
});

test("older commits of the default branch go on below, and scrolling asks for no branch", async ({ page }) => {
  let asked = 0;
  await open(page, () => {
    asked += 1;
    return treeWith(TREE);
  });
  const before = asked;
  await expect(async () => {
    await column(page).evaluate((el) => el.scrollTo(0, el.scrollHeight));
    await expect(rowOf(page, main(120))).toBeVisible({ timeout: 500 });
  }).toPass();
  await expect(page.getByTestId("git-history-place")).toContainText("main");
  // A line that is read asks the fake for the tree too.
  expect(asked).toBe(before);
});

test("a search keeps the plain list, and clearing it brings the tree back", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await open(page);
  await page.getByTestId("git-commit-search").fill("change");
  await expect(page.getByTestId("git-commit-row").first()).toBeVisible();
  await expect(list(page)).toHaveCount(0);
  await page.getByTestId("git-commit-search").fill("");
  await expect(list(page)).toBeVisible();
});

test("a day stands over its commits, today again on the line under older ones, and a branch of another day says its own date", async ({ page }) => {
  const on = (n: number, day: string) => treeCommit(n, { isoTime: `${day}T03:00:00.000Z` });
  // A day of another year says its year too.
  await page.clock.setFixedTime("2026-10-12T12:00:00Z");
  await open(page, () => treeWith({ ...TREE, trunk: [main(1), main(2)], places: [[{ kind: "mine", hash: hashAt(12) }, [twigAt("feat/old", 100)]]], commits: [on(10, "2026-10-12"), on(11, "2026-10-09"), on(12, "2026-10-07"), on(100, "2026-10-01"), on(main(1), "2026-10-12"), on(main(2), "2026-10-11")] }));
  await expect(list(page).getByTestId("git-day")).toHaveText(["October 9", "October 7", "Today", "Yesterday"]);
  await expect(list(page).getByTestId("git-tree-today"), "the first line says today in its heading").toHaveText("Today");
  const time = (n: number) => rowOf(page, n).getByTestId("git-row-time");
  await expect(time(12)).toHaveText(/^\d\d:\d\d$/);
  await expect(time(100)).toHaveText("10/1");
  await expect(rowOf(page, 100).getByTestId("git-row-date")).toHaveAttribute("title", /October 1, 2026/);
});

test("a branch inside another says which one holds it", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  await open(page);
  await sideRow(page, `branch:${HELD}`).click();
  await expect(page.getByTestId("git-place-facts")).toHaveText(`All in ${LONG}`);
  await expect(list(page)).toHaveCount(0);
});

test("a branch with nothing of its own leads to the commit it stands on", async ({ page }) => {
  await open(page, () => treeWith({ ...TREE, mine: [], below: 0, head: main(3), meets: main(3), places: [] }));
  await expect(page.getByTestId("git-tree-held")).toHaveText("All its commits are in main");
  await expect(press(page, main(3))).toHaveAttribute("tabindex", "0");
  await expect(list(page).locator('[data-lane-mark="mine"]')).toHaveCount(1);
});

test("sixty branches draw no more rows than are in view", async ({ page }) => {
  const trunk = Array.from({ length: 30 }, (_, i) => main(i + 1));
  await open(page, () => treeWith({ mine: [100], meets: main(1), trunk, places: trunk.slice(0, 20).map((n) => [{ kind: "trunk", hash: hashAt(n) }, [0, 1, 2].map((k) => twigAt(`feat/b-${n}-${k}`, n * 3 + k))]) }));
  const { drawn, room } = await column(page).evaluate((el) => ({ drawn: el.querySelectorAll('[data-testid="git-tree-row"]').length, room: el.clientHeight }));
  expect(drawn).toBeLessThan(room / 28 + 45);
  expect(drawn).toBeLessThan(91);
});

for (const [name, width, height] of [["wide", 1728, 1085], ["tablet", 1040, 720]] as const) {
  test(`titles and branch names stay apart and inside the column, ${name}`, async ({ page }) => {
    await page.setViewportSize({ width, height });
    await open(page);
    await expectApart(page);
    await page.evaluate(() => (document.documentElement.style.fontSize = "200%"));
    // The page takes the whole width by then, and the list stands behind its button.
    await page.getByTestId("page-list-button").click();
    await expectApart(page);
  });
}

async function expectApart(page: Page) {
  const more = page.getByTestId("git-tree-more").first();
  expect((await more.getByRole("button").boundingBox())!.height).toBeLessThanOrEqual((await more.boundingBox())!.height);
  await expect.poll(() =>
    page.locator('[data-testid="git-tree-row"][data-branch]').evaluateAll((rows) => {
      const end = document.querySelector('[data-testid="git-column"]')!.getBoundingClientRect().right;
      return rows.length > 3 && rows.every((row) => {
        const [title, name] = [row.querySelector('[id$="-title"]')!, row.querySelector("[data-branch-name]")!].map((el) => el.getBoundingClientRect());
        const [middle, over] = [title!, name!].map(({ top, bottom }) => (top + bottom) / 2);
        return title!.width > 40 && name!.width > 40 && over! < middle! && Math.max(title!.right, name!.right) <= end;
      });
    }),
  ).toBe(true);
}

test("the lines stay seen where the system picks the colours", async ({ page }) => {
  await page.emulateMedia({ forcedColors: "active", reducedMotion: "reduce" });
  await open(page);
  const inks = await list(page).locator("[data-lane]").evaluateAll((paths) => paths.map((path) => getComputedStyle(path).stroke));
  const text = await page.evaluate(() => {
    const probe = document.body.appendChild(Object.assign(document.createElement("i"), { style: "color:CanvasText" }));
    return getComputedStyle(probe).color;
  });
  expect(new Set(inks)).toEqual(new Set([text]));
});

const inksOf = (page: Page, name: string) =>
  page.evaluate((branch) => {
    const colour = (el: Element | null | undefined) => (el ? getComputedStyle(el).color : null);
    const row = document.querySelector(`[data-testid="git-tree-row"][data-branch="${branch}"]`)!;
    return { name: colour(row.querySelector("[data-branch-name] > :last-child")), side: colour(document.querySelector(`[data-side="branch:${branch}"] [data-side-lane]`)) };
  }, name);

test("a branch wears one colour in the list and in the sidebar, and its neighbour another", async ({ page }) => {
  await page.setViewportSize({ width: 1728, height: 1085 });
  const names = ["feat/one-commit", "feat/p-1"];
  await open(page, () => treeWith(TREE), {
    refs: refsWith({ head: { kind: "branch", name: "fix/one", hash: hashAt(10) }, branches: [branchLike("fix/one", hashAt(10), { isCurrent: true }), branchLike("main", hashAt(main(1))), ...names.map((name) => branchLike(name, hashAt(200)))] }),
  });
  await expect(page.locator("[data-side-lane]")).toHaveCount(3);
  const [one, other] = await Promise.all(names.map((name) => inksOf(page, name)));
  expect(one!.side).toBe(one!.name);
  expect(other!.side).toBe(other!.name);
  expect(one!.name).not.toBe(other!.name);
});

test("a branch whose files change moves in one place: in the sidebar, and in History once the sidebar draws no row of it", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  const name = "feat/one-commit";
  await open(page, undefined, {
    refs: refsWith({
      head: { kind: "branch", name: "fix/one", hash: hashAt(10) },
      branches: [branchLike("fix/one", hashAt(10), { isCurrent: true }), branchLike("main", hashAt(main(1))), branchLike(name, hashAt(200), { openIn: "/work/one", openInWorktreeId: "one" })],
      worktrees: [
        { id: "main", path: "/work/shop", folderName: "shop", branch: "fix/one", hash: hashAt(10), isThis: true, isMissing: false },
        { id: "one", path: "/work/one", folderName: "one", branch: name, hash: hashAt(200), isThis: false, isMissing: false },
      ],
    }),
  }, ["one"]);
  const inHistory = list(page).locator("[data-agent-moves]");
  const inSide = sideRow(page, `branch:${name}`).locator("[data-agent-moves]");
  await expect(list(page)).toContainText("Changing");
  await expect(inHistory, "its group is folded at first").toHaveCount(1);
  await sideRow(page, "branches/elsewhere").click();
  await expect(inSide).toHaveCount(1);
  await expect(inHistory).toHaveCount(0);
  await sideRow(page, "branches").click();
  await expect(inSide).toHaveCount(0);
  await expect(inHistory).toHaveCount(1);
  await sideRow(page, "branches").click();
  await expect(inHistory).toHaveCount(0);
  await page.getByTestId("git-side-fold").click();
  await expect(inHistory).toHaveCount(1);
});

test("the default branch's line is origin's by name while the local one stands on an older commit", async ({ page }) => {
  const ahead = treeWith(TREE);
  await open(page, () => ({ ...ahead, trunk: { ...ahead.trunk!, against: "origin/main", names: [] } }));
  await expect(list(page)).toContainText("origin/main");
  await expect(list(page).getByText("main", { exact: true })).toHaveCount(0);
});
