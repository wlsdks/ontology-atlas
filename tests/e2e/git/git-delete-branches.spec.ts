import { expect, test } from "@playwright/test";

import { branchLike, refsWith } from "../../helpers/repository-refs";
import { actingRepository } from "./acting-repository";
import { openGit, sideRow } from "./git-bridge";

/** Merged branches deleted in one question, and brought back from the card that says so. */

const at = (n: number) => String(n).padStart(40, "0");
const MERGED = ["done/a", "done/b", "done/c"];
const refs = () =>
  refsWith({
    head: { kind: "branch", name: "main", hash: at(1) },
    branches: [
      branchLike("main", at(1), { isCurrent: true }),
      branchLike("feat/open", at(2)),
      branchLike("docs/held", at(3), { openIn: "/work/held", openInWorktreeId: "held" }),
      ...MERGED.map((name, i) => branchLike(name, at(10 + i), { committedAt: new Date(Date.UTC(2026, 11, 20 - i)).toISOString() })),
    ],
    remotes: [{ name: "origin", branches: [{ name: "main", hash: at(1), subject: "a change", committedAt: null }], leftOut: 0 }],
  });
const past = { defaultBranch: "main", against: "origin/main", commits: { "feat/open": 2, "docs/held": 0, ...Object.fromEntries(MERGED.map((name) => [name, 0])) } };

test("merged branches go in one question and come back with Undo, twice", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  const repository = await actingRepository(page, { refs: refs(), past });
  await openGit(page);
  const question = page.getByTestId("git-delete-branches");
  const notice = page.getByTestId("git-branches-notice");
  const choose = page.getByTestId("git-side-delete-merged");
  for (const round of [1, 2]) {
    await choose.click();
    await expect(question.getByRole("heading")).toHaveText("Delete 3 merged branches?");
    await expect(question).toContainText("Every commit is in origin/main.");
    await expect(question.getByRole("button", { name: "Cancel" }), "the keyboard is not on the press that deletes").toBeFocused();
    await expect(question.getByRole("checkbox", { checked: true })).toHaveCount(3);
    await question.getByText("done/b").click();
    await question.getByRole("button", { name: "Delete 2 branches" }).click();
    await expect(question).toHaveCount(0);
    await expect(notice).toContainText("Deleted 2 branches");
    await expect(sideRow(page, "branch:done/a")).toHaveCount(0);
    await expect(sideRow(page, "branch:done/b")).toBeVisible();
    await page.getByTestId("app-nav-rail-item-map").click();
    await page.getByTestId("app-nav-rail-item-git").click();
    await expect(page.getByTestId("map-navigation-kept")).toHaveCount(0);
    await notice.getByRole("button", { name: "Undo" }).click();
    await expect(notice).toContainText("Brought 2 branches back");
    await expect(notice.getByRole("button", { name: "Undo" })).toHaveCount(0);
    for (const name of MERGED) await expect(sideRow(page, `branch:${name}`), `round ${round}`).toBeVisible();
  }
  const tips = [{ name: "done/a", hash: at(10) }, { name: "done/c", hash: at(12) }];
  expect(repository.pressed.map(({ act, input }) => [act, (input as { branches: unknown }).branches])).toEqual(
    [1, 2].flatMap(() => [["branches_delete", expect.arrayContaining(tips)], ["branches_restore", expect.arrayContaining(tips)]]),
  );
});

test("nothing ticked deletes nothing, and what Git left is named with its reason", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  const repository = await actingRepository(page, { refs: refs(), past });
  await openGit(page);
  const question = page.getByTestId("git-delete-branches");
  await page.getByTestId("git-side-delete-merged").click();
  for (const name of MERGED) await question.getByText(name).click();
  await expect(question.getByTestId("git-delete-branches-go")).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(question).toHaveCount(0);
  repository.leaveBranches([{ name: "done/a", because: { kind: "moved" } }, { name: "done/b", because: { kind: "open-in", folder: "/work/b" } }]);
  await page.getByTestId("git-side-delete-merged").click();
  await question.getByTestId("git-delete-branches-go").click();
  const notice = page.getByTestId("git-branches-notice");
  await expect(notice).toContainText("Deleted 1 branch");
  await expect(notice.getByRole("listitem")).toHaveText(["Kept, because their commits changed meanwhile: done/a", "Kept, because another worktree uses them: done/b"]);
  await notice.getByRole("button", { name: "Close" }).click();
  await expect(notice).toHaveCount(0);
});
