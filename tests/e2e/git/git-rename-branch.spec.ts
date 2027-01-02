import { expect, test } from "@playwright/test";

import { branchLike, refsWith } from "../../helpers/repository-refs";
import { actingRepository } from "./acting-repository";
import { openGit, sideRow } from "./git-bridge";

/** A branch gets another name from its row or from the band, and its old one again from the card that says so. */

const at = (n: number) => String(n).padStart(40, "0");
const followed = (name: string) => ({ kind: "held" as const, name: `origin/${name}`, apart: { ahead: 0, behind: 0 } });
const refs = () =>
  refsWith({
    head: { kind: "branch", name: "main", hash: at(1) },
    branches: [
      branchLike("main", at(1), { isCurrent: true, upstream: followed("main") }),
      branchLike("feat/login", at(2), { upstream: followed("feat/login") }),
      branchLike("feat/local", at(3)),
      branchLike("docs/held", at(4), { openIn: "/work/held", openInWorktreeId: "held" }),
    ],
    remotes: [{ name: "origin", branches: [{ name: "main", hash: at(1), subject: "a change", committedAt: null }, { name: "feat/login", hash: at(2), subject: "a change", committedAt: null }], leftOut: 0 }],
  });
const past = { defaultBranch: "main", against: "origin/main", commits: { "feat/login": 2, "feat/local": 1, "docs/held": 3 }, likelyKept: [] as string[] };

test("a branch is renamed from its row and back, twice, and the open page goes with it", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  const repository = await actingRepository(page, { refs: refs(), past });
  await openGit(page);
  const question = page.getByTestId("git-rename-branch");
  const notice = page.getByTestId("git-renamed-notice");
  const field = question.getByRole("textbox", { name: "New name" });
  await sideRow(page, "branch:feat/login").click();
  for (const round of [1, 2]) {
    await sideRow(page, "branch:feat/login").click({ button: "right" });
    await page.getByTestId("git-menu-rename").click();
    await expect(question.getByRole("heading")).toHaveText("Rename feat/login");
    await expect(field).toBeFocused();
    await expect(question.getByTestId("git-rename-remote")).toHaveText("The next push makes a new remote branch. Open PRs stay on the old one.");
    await expect(question.getByTestId("git-rename-go"), "the same name is no new one").toBeDisabled();
    // Only what follows the last slash is marked.
    await page.keyboard.type("main");
    await expect(field).toHaveValue("feat/main");
    await field.fill("feat/local");
    await expect(question).toContainText("This branch already exists: feat/local");
    await expect(question.getByTestId("git-rename-go")).toBeDisabled();
    await field.fill("feat/sign in");
    await expect(field).toHaveValue("feat/sign-in");
    await page.keyboard.press("Enter");
    await expect(question).toHaveCount(0);
    await expect(notice).toContainText("Renamed: feat/login → feat/sign-in");
    await expect(page.locator("body"), "the window went, and the focus did not go with it").not.toBeFocused();
    await expect(sideRow(page, "branch:feat/sign-in"), `round ${round}`).toHaveAttribute("aria-current", "true");
    await expect(page.getByTestId("git-place-head")).toContainText("feat/sign-in");
    await expect(sideRow(page, "branch:feat/login")).toHaveCount(0);
    await page.getByTestId("app-nav-rail-item-map").click();
    await page.getByTestId("app-nav-rail-item-git").click();
    await notice.getByTestId("git-rename-undo").click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByRole("status").filter({ hasText: "Back to the old name: feat/login" })).toHaveCount(1);
    await expect(sideRow(page, "branch:feat/login"), "the press went with its card").toBeFocused();
  }
  const there = ["branch_rename", expect.objectContaining({ branch: "feat/login", name: "feat/sign-in", follow: null })];
  const back = ["branch_rename", expect.objectContaining({ branch: "feat/sign-in", name: "feat/login", follow: "origin" })];
  expect(repository.pressed.map(({ act, input }) => [act, input])).toEqual([there, back, there, back]);
});

test("the checked-out branch is renamed from the list under it, and one another worktree has open is not", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  const repository = await actingRepository(page, { refs: refs(), past });
  await openGit(page);
  await sideRow(page, "branches/elsewhere").click();
  await sideRow(page, "branch:docs/held").click({ button: "right" });
  await expect(page.getByTestId("git-menu-rename")).toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("git-menu-rename")).toContainText("open in another worktree");
  await page.keyboard.press("Escape");
  await page.getByTestId("git-branch-press").click();
  await page.getByTestId("git-finder-rename").click();
  await page.getByTestId("git-rename-branch").getByRole("textbox").fill("trunk");
  repository.refuse("branch_rename", { kind: "name-not-allowed", name: "trunk" });
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("git-rename-branch"), "a refused name is said under the field, which keeps it").toContainText("Git does not allow the name trunk");
  await expect(page.getByTestId("git-rename-branch").getByRole("textbox")).toHaveValue("trunk");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("git-rename-branch")).toHaveCount(0);
  await page.getByTestId("git-branch-press").click({ button: "right" });
  await page.getByTestId("git-menu-rename").click();
  await expect(page.getByTestId("git-rename-branch").getByRole("heading")).toHaveText("Rename main");
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("git-branch-press")).toBeFocused();
  expect(repository.pressed).toEqual([]);
});

test("a branch whose changes main has as another commit stands merged, and only whole ones are offered to delete", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await actingRepository(page, { refs: refs(), past: { ...past, commits: { ...past.commits, "feat/local": 0 } }, landed: { [at(2)]: at(1) } });
  await openGit(page);
  await expect(sideRow(page, "branches/merged")).toContainText("1");
  await expect(sideRow(page, "branches/landed")).toContainText("Merged as new commits");
  await sideRow(page, "branch:feat/login").click();
  await expect(page.getByTestId("git-side").locator('[data-side="branches/landed"] ~ [data-side="branch:feat/login"]')).toHaveCount(1);
  await sideRow(page, "branch:feat/login").click({ button: "right" });
  await expect(page.getByTestId("git-menu-rename")).toBeVisible();
  await expect(page.getByTestId("git-menu-merge"), "a merge would bring the same changes again").toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.getByTestId("git-side-delete-merged").click();
  await expect(page.getByTestId("git-delete-branches").getByRole("checkbox")).toHaveCount(1);
  await expect(page.getByTestId("git-delete-branches")).not.toContainText("feat/login");
});
