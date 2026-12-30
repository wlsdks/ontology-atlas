import { expect, test, type Page } from "@playwright/test";

import type { GitDiscardAnswer } from "@/shared/lib/git/repository/discard";
import type { GitPastCommit } from "@/shared/lib/git/repository/history";

import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { answerCommits, commitAnswer } from "./commit-answers";
import { answerDiscards, discardAsks, discardComesTo, putBackComesTo, recordedHeld, type DiscardAnswers } from "./discard-answers";
import { goToPlace, gitActs, installGitBridge } from "./git-bridge";
import { answerRepository, changesWith, linesLike, recordedChanges, repositoryCalls, rowLike } from "./repository-answers";

/** Discard asks first, says what came of it where the file stood, and gives the text back until the app closes. */

const EDITED = "src/b.ts";
const rows = [
  rowLike("src/app.ts", "src/a.ts"),
  rowLike("src/app.ts", EDITED),
  rowLike("src/new.ts", "src/new.ts"),
  rowLike("src/gone.ts", "src/gone.ts"),
  rowLike("map/new-name.md", "map/new-name.md"),
];
const HELD_EDIT = { asks: discardAsks("changed", "src/app.ts"), comesTo: discardComesTo("changed", "src/app.ts") };

async function openTab(page: Page, answers: Partial<DiscardAnswers> = {}, changes = changesWith(rows, { branch: "main" }), commits?: GitPastCommit[]): Promise<void> {
  await installGitBridge(page, { status: { ahead: 0 } });
  await answerRepository(page, { changes: [changes], commits, lines: ["src/a.ts", EDITED].map((path) => linesLike("src/app.ts", path)) });
  await answerCommits(page, { commits: [{ answer: commitAnswer("committed", { hash: "5f0c1d27".padEnd(40, "0") }), then: changesWith([rows[0]!], { branch: "main" }) }] });
  await answerDiscards(page, {
    asks: { "*": HELD_EDIT.asks, "src/new.ts": discardAsks("new"), "src/gone.ts": discardAsks("deleted"), "map/new-name.md": discardAsks("renamed") },
    comesTo: { "*": HELD_EDIT.comesTo, "src/new.ts": discardComesTo("new"), "map/new-name.md": discardComesTo("renamed") },
    ...answers,
  });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await goToPlace(page, "changes");
  await expect(page.getByTestId("git-commit-place").or(page.getByTestId("git-held-line")).first()).toBeVisible();
  await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
}

const fileRow = (page: Page, path: string) => page.locator(`[data-testid="git-file-row"][data-path="${path}"]`);
const inPane = (page: Page, path: string) => page.locator(`[data-pane-file="${path}"]`);
const question = (page: Page) => page.getByTestId("git-discard-question");
const said = (page: Page) => page.getByTestId("git-file-said");
const held = (page: Page) => page.getByTestId("git-held");
const press = async (page: Page, path: string) => {
  await fileRow(page, path).getByRole("button").click();
  await inPane(page, path).getByRole("button", { name: /^Discard/ }).click();
};
const discard = async (page: Page, path: string) => {
  await press(page, path);
  await question(page).getByTestId("git-discard-confirm").click();
};
const leaveAndReturn = async (page: Page) => {
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("git-commit-place")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("git-commit-place")).toBeVisible();
};

// A word another change removed shows as its key; neither the types nor the unit tests notice.
test.afterEach(async ({ page }) => {
  expect(await page.locator("body").innerHTML()).not.toContain("atlasGit.");
});

test("asks on Cancel, and Cancel or Escape changes nothing and leads back to the press", async ({ page }) => {
  await openTab(page);
  await press(page, EDITED);
  await expect(question(page)).toContainText("Discard the changes in b.ts?");
  await expect(question(page)).toContainText("2 uncommitted changes go. You can put them back until you close Atlas.");
  await expect(question(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  // An open question outlasts a visit elsewhere.
  await leaveAndReturn(page);
  await expect(question(page)).toBeVisible();
  await question(page).getByRole("button", { name: "Cancel" }).click();
  await expect(question(page)).toHaveCount(0);
  const opener = inPane(page, EDITED).getByRole("button", { name: "Discard b.ts" });
  await expect(opener).toBeFocused();
  await opener.press("Enter");
  await expect(question(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(opener).toBeFocused();
  expect(await repositoryCalls(page, "git_discard")).toEqual([]);
});

test("a discarded edit is put back with the choice made about it, and the message stands all along", async ({ page }) => {
  await openTab(page);
  await page.getByTestId("git-commit-title").fill("fix(shop): count refunds");
  await fileRow(page, EDITED).getByRole("checkbox").click();
  await fileRow(page, "src/a.ts").getByRole("checkbox").click();
  await expect(page.getByTestId("git-commit")).toHaveText("Commit 3 files");
  await fileRow(page, EDITED).getByRole("checkbox").click();
  await discard(page, EDITED);
  await expect(said(page)).toContainText("Discarded the changes in b.ts. You can put them back until you close Atlas.");
  await expect(fileRow(page, EDITED)).toHaveCount(0);
  expect(await repositoryCalls(page, "git_discard")).toEqual([
    { vaultPath: expect.any(String), path: EDITED, oldPath: null, stamp: `stamp of ${EDITED}`, held: true, instead: null },
  ]);
  const putBack = said(page).getByRole("button", { name: "Put back" });
  await expect(putBack).toBeFocused();
  // The text stands once: not in the list too, while its result does.
  await expect(held(page)).toHaveCount(0);
  await putBack.click();
  await expect(inPane(page, EDITED)).toContainText("b.ts is back as it was.");
  await expect(fileRow(page, EDITED).getByRole("checkbox")).toBeChecked();
  await expect(fileRow(page, "src/a.ts").getByRole("checkbox")).not.toBeChecked();
  await expect(page.getByTestId("git-commit-title")).toHaveValue("fix(shop): count refunds");
});

test("each kind of file says what the press does and what came of it", async ({ page }) => {
  await openTab(page);
  await press(page, "src/new.ts");
  await expect(question(page)).toContainText("Move new.ts to the Trash?");
  await question(page).getByRole("button", { name: "Move to Trash" }).click();
  await expect(said(page)).toContainText("Moved new.ts to the Trash.");
  const steps = await page.getByTestId("git-file-step").allTextContents();
  // Which headings are drawn hangs on where the pane stands, so each of them is held to the count.
  const count = await page.getByTestId("git-file-row").count();
  expect(steps.map((step) => step.split(" / ")[1]), "the sentence it left is no file to step to").toEqual(steps.map(() => String(count)));
  expect(steps.length).toBeGreaterThan(0);
  await said(page).getByRole("button", { name: "Show in Trash" }).click();
  expect(await repositoryCalls(page, "git_show_trashed")).toEqual([{ vaultPath: expect.any(String), trashed: 1 }]);

  await press(page, "map/new-name.md");
  await expect(question(page)).toContainText("new-name.md goes to the Trash, and old-name.md comes back from the last commit.");
  await question(page).getByRole("button", { name: "Discard" }).click();
  await expect(said(page)).toContainText("Moved new-name.md to the Trash. old-name.md is back.");

  await press(page, "src/gone.ts");
  await expect(question(page)).toContainText("Bring gone.ts back?");
  await question(page).getByRole("button", { name: "Bring back" }).click();
  await expect(said(page)).toContainText("gone.ts is back, as it was in the last commit.");
  await said(page).getByRole("button", { name: "Delete again" }).click();
  await expect(fileRow(page, "src/gone.ts")).toBeVisible();
  await expect(said(page)).toHaveCount(0);
});

test("a file in a Trash that does not say where is said to be there, with no press to show it", async ({ page }) => {
  await openTab(page, { comesTo: { "src/new.ts": { ...discardComesTo("new"), trashed: null } as GitDiscardAnswer } });
  await press(page, "src/new.ts");
  await question(page).getByRole("button", { name: "Move to Trash" }).click();
  await expect(said(page)).toContainText("Moved new.ts to the Trash.");
  await expect(said(page).getByRole("button")).toHaveCount(0);
});

test("a text that cannot be held goes to the Trash, and one that nothing can keep is said to be lost", async ({ page }) => {
  await openTab(page, {
    asks: { [EDITED]: discardAsks("no room to hold it"), "src/a.ts": discardAsks("no Trash here and no room") },
    comesTo: { [EDITED]: discardComesTo("no room to hold it"), "src/a.ts": { state: "done", putBack: null, trashed: null, stillStaged: [] } },
  });
  await press(page, EDITED);
  await expect(question(page)).toContainText("The file as it is now goes to the Trash, and the last commit's version comes back.");
  await question(page).getByTestId("git-discard-confirm").click();
  await expect(said(page)).toContainText("Moved the edited b.ts to the Trash. The last commit's version is back.");
  expect(await repositoryCalls(page, "git_discard")).toEqual([expect.objectContaining({ held: false, instead: "trash" })]);
  await press(page, "src/a.ts");
  await expect(question(page)).toContainText("These changes cannot be recovered.Uncommitted changes go. Atlas has no room to keep the text.");
  await expect(question(page).getByRole("button", { name: "Discard for good" })).toBeVisible();
  await question(page).getByTestId("git-discard-confirm").click();
  await expect(said(page)).toContainText("Discarded the changes in a.ts");
  await expect(said(page).getByRole("button")).toHaveCount(0);
});

for (const [name, answer, words] of [
  ["the Trash refuses", discardComesTo("the Trash refuses"), "Could not move b.ts to the Trash. The file is still there."],
  ["there is no Trash", discardComesTo("no Trash here"), "Atlas cannot use this computer's Trash."],
  ["another Git writes", discardComesTo("another Git holds the lock"), "Another program is using Git here. Try again in a moment."],
  ["its staged text differs", discardComesTo("refused", "src/partly.ts"), "Not discarded. b.ts has staged text that differs from the file"],
  ["its name is taken", discardComesTo("refused", "place"), "Not discarded. Something else now stands where b.ts would come back."],
  ["it changed since", { state: "changed" }, "Not discarded. b.ts changed after it was shown."],
] as const) {
  test(`nothing goes when ${name}, and the file says so`, async ({ page }) => {
    await openTab(page, { comesTo: { "*": answer } });
    await discard(page, EDITED);
    await expect(inPane(page, EDITED).getByRole("alert")).toContainText(words);
    await expect(question(page)).toHaveCount(0);
    await expect(fileRow(page, EDITED)).toBeVisible();
    await expect(inPane(page, EDITED).getByRole("button", { name: "Discard b.ts" })).toBeFocused();
  });
}

test("after the next act a discarded file is listed under its act, and is put back from there", async ({ page }) => {
  await openTab(page);
  await discard(page, EDITED);
  await expect(said(page)).toBeVisible();
  await leaveAndReturn(page);
  await expect(said(page)).toContainText("Discarded the changes in b.ts.");
  await page.getByTestId("git-commit-title").fill("fix(shop): count refunds");
  await page.getByTestId("git-commit").click();
  await expect(page.getByTestId("git-commit-made")).toBeVisible();
  await expect(said(page)).toHaveCount(0);
  await held(page).getByRole("button", { name: "1 file you can put back" }).click();
  await expect(held(page)).toContainText("Kept until you close Atlas. A file that has changed since is not overwritten.");
  await expect(held(page).getByRole("heading")).toContainText("Discarded");
  await held(page).getByRole("button", { name: "Put back b.ts" }).click();
  await expect(held(page)).toHaveCount(0);
  await expect(inPane(page, EDITED)).toContainText("b.ts is back as it was.");
});

test("a file with newer changes is not overwritten: its kept text is copied, a secret one never", async ({ page }) => {
  await openTab(page, { held: recordedHeld(), putBack: [putBackComesTo("changed since"), putBackComesTo("secret changed since")] });
  await held(page).getByRole("button", { name: "4 files you can put back" }).click();
  await held(page).getByRole("button", { name: "Put back orders.md" }).click();
  await expect(held(page).getByRole("alert")).toContainText("Not put back. orders.md has newer changes.");
  await held(page).getByRole("button", { name: "Copy the kept text" }).click();
  expect(await repositoryCalls(page, "git_held_text")).toEqual([{ vaultPath: expect.any(String), putBack: 5 }]);
  await held(page).getByRole("button", { name: "Put back .env" }).click();
  await expect(held(page).getByRole("alert")).toContainText("Move that file somewhere else, then press Put back.");
  await expect(held(page).getByRole("button", { name: "Copy the kept text" })).toHaveCount(0);
  await expect(held(page).getByRole("button", { name: "Delete again gone.ts" })).toBeVisible();
  expect(await gitActs(page)).toEqual([]);
});

const many = Array.from({ length: 26 }, (_, index) => rowLike("src/app.ts", `src/file-${String(index).padStart(2, "0")}.ts`, { added: 1, removed: 1 }));
const past = Array.from({ length: 40 }, (_, index) => ({ hash: String(index).padEnd(40, "0"), shortHash: String(index).padStart(8, "0"), subject: `fix(shop): step ${index}`, author: "Jun", merge: false, brought: null, broughtBy: null, pullRequestTitle: null, tags: [], isoTime: "2026-12-20T09:00:00+09:00" }));
const heldLine = (page: Page) => held(page).getByTestId("git-held-line");
const boxOf = (locator: ReturnType<Page["locator"]>) => locator.evaluate((element) => {
  const { top, bottom } = element.getBoundingClientRect();
  return { top, bottom };
});

test("with nothing uncommitted the files that can be put back still stand in Changes", async ({ page }) => {
  await openTab(page, { held: recordedHeld() }, recordedChanges("nothing changed"), past);
  await heldLine(page).getByRole("button").click();
  await expect(held(page).getByRole("button", { name: "Put back orders.md" })).toBeInViewport();
});

test("the way back keeps to the floor under a long list, and its press brings the held files up", async ({ page }) => {
  await openTab(page, { held: recordedHeld() }, changesWith(many, { branch: "main" }), past);
  const column = page.getByTestId("git-column");
  const floor = (await boxOf(column)).bottom;
  expect((await boxOf(heldLine(page))).bottom).toBeCloseTo(floor, 0);
  // The keys keep a row clear of all that stands at the foot.
  await fileRow(page, "src/file-00.ts").getByRole("button").focus();
  for (let index = 1; index < 24; index += 1) {
    await page.keyboard.press("ArrowDown");
    await expect.poll(async () => (await boxOf(page.locator("[data-row-index]:focus"))).bottom).toBeLessThanOrEqual(floor - 36);
  }
  const toggle = heldLine(page).getByRole("button", { name: "4 files you can put back" });
  await toggle.click();
  // Each of them stands in view, with nothing under them to scroll to.
  await expect(held(page).getByRole("button", { name: /^Put back / }).last()).toBeInViewport({ ratio: 1 });
  await expect(held(page).getByRole("button", { name: "Put back orders.md" })).toBeInViewport();

  // Out of sight again, it is brought back rather than closed.
  await column.evaluate((element) => element.scrollTo(0, 0));
  await toggle.click();
  await expect(held(page).getByRole("button", { name: "Put back orders.md" })).toBeInViewport();
  await toggle.click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("a refused Put back is read whole over the foot, wherever its row stood", async ({ page }) => {
  await openTab(page, { held: recordedHeld(), putBack: [putBackComesTo("secret changed since")] }, changesWith(many, { branch: "main" }));
  const column = page.getByTestId("git-column");
  await heldLine(page).getByRole("button").click();
  const press = held(page).getByRole("button", { name: "Put back .env" });
  await expect(press).toBeInViewport();
  // The row at the very floor, which there is room for once the list has unfolded.
  await expect.poll(() => column.evaluate((element) => {
    const row = element.querySelector('[aria-label="Put back .env"]')!.closest("li")!;
    const away = () => row.getBoundingClientRect().bottom - element.getBoundingClientRect().bottom;
    element.scrollBy(0, away());
    return Math.abs(Math.round(away()));
  })).toBe(0);
  await press.click();
  const words = held(page).getByRole("alert").locator("p");
  await expect(words).toContainText("Move that file somewhere else");
  const { bottom } = await boxOf(column);
  await expect.poll(async () => Math.round(bottom - (await boxOf(words)).bottom)).toBe(8);
});

test("Discard waits where Git holds another text than the file, and its press says why", async ({ page }) => {
  await openTab(page, { asks: { "*": discardAsks("refused", "src/partly.ts") } }, changesWith([rowLike("partly.ts", "src/partly.ts"), rows[4]!], { branch: "main" }));
  const waiting = inPane(page, "src/partly.ts").getByRole("button", { name: /^Discard/ });
  await expect(waiting).toHaveAttribute("aria-disabled", "true");
  await expect(inPane(page, "map/new-name.md").getByRole("button", { name: /^Discard/ })).not.toHaveAttribute("aria-disabled", "true");
  await waiting.click({ force: true });
  await expect(inPane(page, "src/partly.ts").getByRole("alert")).toContainText("Not discarded.");
  await expect(question(page)).toHaveCount(0);
  expect(await repositoryCalls(page, "git_discard")).toEqual([]);
});
