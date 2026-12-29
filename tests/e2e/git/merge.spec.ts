import { expect, test, type Locator, type Page } from "@playwright/test";

import type { GitChangedRow } from "@/shared/lib/git/repository/changes";
import type { GitConflict, GitStopped } from "@/shared/lib/git/repository/merge";

import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { answerCommits, commitAnswer } from "./commit-answers";
import { answerDiscards, putBackComesTo } from "./discard-answers";
import { installGitBridge } from "./git-bridge";
import {
  abortAsks, abortComesTo, answerMerge, conflictLines, finishComesTo, mergeNow, settleComesTo, stoppedAt, type MergeAnswers,
} from "./merge-answers";
import { answerRepository, changesWith, comeToFront, nowAnswers, recordedChanges, repositoryCalls, rowLike } from "./repository-answers";

/** A stopped merge is settled, finished or aborted here, and nothing of it goes that was not named. */

const PAGE = "map/orders.md";
const PICTURE = "cover.png";
const THEIRS_GONE = "src/theirs-gone.ts";
const SECRET = ".env";
const CLEAN = "src/clean.ts";
/** One red pixel. */
const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==";

const inConflict = (path: string) => rowLike("src/app.ts", path, { change: "conflict", noTick: "conflict", startsTicked: false });
const brought = (path: string) => rowLike("src/app.ts", path, { staged: "whole" });
const during = (stopped: GitStopped, more: GitChangedRow[] = []) =>
  changesWith([...stopped.files.map((file) => inConflict(file.path)), ...stopped.cleanPaths.map(brought), ...more], { branch: "main", operation: stopped.operation });

async function openStopped(page: Page, answers: Partial<MergeAnswers> & { stopped: GitStopped }, more: { rows?: GitChangedRow[]; putBack?: Parameters<typeof answerDiscards>[1]["putBack"]; locale?: string } = {}): Promise<void> {
  await installGitBridge(page, { status: { ahead: 0 } });
  await answerRepository(page, { changes: [during(answers.stopped, more.rows)] });
  await answerCommits(page, { commits: [{ answer: commitAnswer("committed") }] });
  await answerDiscards(page, { asks: {}, comesTo: {}, putBack: more.putBack });
  await answerMerge(page, { lines: conflictLines("every shape"), picture: { ours: PIXEL, theirs: PIXEL }, then: recordedChanges("nothing changed"), ...answers });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(place(page)).toBeVisible();
  await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
}

const place = (page: Page) => page.getByTestId("git-stopped");
const conflictRow = (page: Page, path: string) => page.locator(`[data-testid="git-conflict-row"][data-path="${path}"]`);
const inPane = (page: Page, path: string) => page.locator(`[data-pane-file="${path}"]`);
const howTo = (page: Page, path: string) => inPane(page, path).getByTestId("git-how-to-resolve");
const opacityOf = (at: Locator) => at.evaluate((element) => {
  let shown = 1;
  for (let each: Element | null = element; each; each = each.parentElement) shown *= Number(getComputedStyle(each).opacity);
  return shown;
});
const finish = (page: Page) => page.getByTestId("git-merge-finish");
const abort = (page: Page) => page.getByTestId("git-merge-abort");
const question = (page: Page) => page.getByTestId("git-abort-question");
const said = (page: Page) => page.getByTestId("git-file-said");
const openFile = async (page: Page, path: string) => {
  await conflictRow(page, path).getByRole("button").click();
  await expect(inPane(page, path)).toBeInViewport();
};
const onlyOf = (state: string, path: string, more: Partial<GitConflict> = {}): GitStopped => {
  const all = stoppedAt(state);
  const files = all.files.filter((file) => file.path === path).map((file) => ({ ...file, ...more }));
  return { ...all, files, ready: files.every((file) => file.settled !== null) };
};

// A word another change removed shows as its key; neither the types nor the unit tests notice.
test.afterEach(async ({ page }) => {
  expect(await page.locator("body").innerHTML()).not.toContain("atlasGit.");
});

test("a conflict stands as its two sides, without marks, and nothing is committed or sent until each is settled", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("every shape") });
  await expect(place(page)).toContainText("Merge not finished");
  await expect(place(page)).toContainText("Merging side into main.");
  await expect(place(page)).toContainText("Resolve 6 more files to finish.");
  await expect(page.getByTestId("git-commit-title")).toHaveCount(0);
  await expect(conflictRow(page, PAGE)).toContainText("1 conflict");
  await expect(conflictRow(page, PICTURE)).toContainText("Choose a side");
  await expect(conflictRow(page, THEIRS_GONE)).toContainText("Deleted on the other side");

  await openFile(page, PAGE);
  const sides = inPane(page, PAGE).getByTestId("git-side");
  await expect(sides).toHaveCount(2);
  await expect(sides.first()).toContainText("This branch");
  await expect(sides.first().locator("mark")).toHaveText("card");
  await expect(sides.last()).toContainText("side");
  await expect(sides.last().locator("mark")).toHaveText("bank");
  // The numbers are those of the file on disk, where the marks still stand.
  await expect(sides.first().locator("[data-side-line] > span").first()).toHaveText("7");
  await expect(sides.last().locator("[data-side-line] > span").first()).toHaveText("9");
  await expect(inPane(page, PAGE)).toContainText("title: Orders");
  // The marks stand in the sentence that says what to do with them, and in no line of the file.
  await expect(howTo(page, PAGE)).toHaveText("In your editor, keep only the lines you want, delete the <<<<<<<, ======= and >>>>>>> lines, and save. The file then shows as Resolved.");
  await expect(inPane(page, PAGE).getByTestId("changed-lines").or(sides).filter({ hasText: /<{7}|={7}|>{7}/ })).toHaveCount(0);
  await openFile(page, THEIRS_GONE);
  await expect(howTo(page, THEIRS_GONE)).toHaveCount(0);

  // A press that waits leads to what it waits for.
  await expect(finish(page)).toHaveAttribute("aria-disabled", "true");
  await finish(page).click({ force: true });
  await expect(conflictRow(page, SECRET).getByRole("button")).toBeFocused();
  expect(await repositoryCalls(page, "git_merge_finish")).toEqual([]);
  await page.getByTestId("git-sync").getByRole("button", { name: "Push" }).click({ force: true });
  await expect(page.getByTestId("git-answer")).toContainText("Finish or abort the merge first.");
});

test("a side, a file kept and one deleted are chosen here, and each choice can be changed", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("every shape") });
  await openFile(page, PICTURE);
  await expect(inPane(page, PICTURE).getByRole("img")).toHaveCount(2);
  await inPane(page, PICTURE).getByRole("button", { name: /^Use the other side's file/ }).click();
  await expect(conflictRow(page, PICTURE)).toHaveAttribute("data-settled", "theirs");
  await expect(conflictRow(page, PICTURE)).toContainText("Other side's file");
  await expect(place(page)).toContainText("Resolve 5 more files to finish.");
  await expect(inPane(page, PICTURE).getByRole("button", { name: /^Use the other side's file/ })).toBeFocused();
  await inPane(page, PICTURE).getByRole("button", { name: /^Use this branch's file/ }).click();
  await expect(conflictRow(page, PICTURE)).toHaveAttribute("data-settled", "ours");
  const asked = await repositoryCalls(page, "git_conflict_settle");
  expect(asked.map(({ path, stamp, choice, replace }) => [path, stamp, choice, replace])).toEqual([
    [PICTURE, `stamp of ${PICTURE}`, "theirs", undefined],
    [PICTURE, `${PICTURE} theirs`, "ours", undefined],
  ]);

  await openFile(page, THEIRS_GONE);
  await expect(inPane(page, THEIRS_GONE)).toContainText("ours");
  await inPane(page, THEIRS_GONE).getByRole("button", { name: /^Delete the file/ }).click();
  await expect(conflictRow(page, THEIRS_GONE)).toContainText("File deleted");
  await inPane(page, THEIRS_GONE).getByRole("button", { name: /^Keep the file/ }).click();
  await expect(conflictRow(page, THEIRS_GONE)).toContainText("File kept");
});

test("a file held back shows no number, text or size, and is settled by its two presses", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("every shape") });
  await openFile(page, SECRET);
  await expect(inPane(page, SECRET)).toContainText("May hold secrets, so Atlas does not read it.");
  // Which of the files it is stands in its heading, and is no number of the file.
  expect((await inPane(page, SECRET).innerText()).replace(/\d+ \/ \d+/, "")).not.toMatch(/kB|\d/);
  await inPane(page, SECRET).getByRole("button", { name: /^Use this branch's file/ }).click();
  await expect(conflictRow(page, SECRET)).toHaveAttribute("data-settled", "ours");
  expect((await repositoryCalls(page, "git_conflict_lines")).map(({ path }) => path)).not.toContain(SECRET);
});

test("the row names the side that is on disk after every press, though another Git writes beside it", async ({ page }) => {
  const stopped = onlyOf("every shape", PICTURE);
  await openStopped(page, { stopped });
  await openFile(page, PICTURE);
  // An editor that answers each change of the index with a `git status` of its own, over a window that is not in front.
  await page.evaluate(() => void (document.hasFocus = () => false));
  await nowAnswers(page, { ...during(stopped), lock: { file: "/work/shop/.git/index.lock", forSeconds: 0 } });
  const onDisk = () => page.evaluate(() => (window as unknown as { __merge: MergeAnswers }).__merge.stopped!.files[0]!.settled);
  for (const side of ["theirs", "ours", "theirs"] as const) {
    const shown = (await conflictRow(page, PICTURE).getAttribute("data-settled")) ?? "null";
    await inPane(page, PICTURE).locator(`[data-focus="${side}"]`).click();
    await expect(conflictRow(page, PICTURE)).toHaveAttribute("data-settled", side);
    expect(await onDisk()).toBe(side);
    // Sent back with the state its row showed, so no press is refused for the one before it.
    expect((await repositoryCalls(page, "git_conflict_settle")).at(-1)).toMatchObject({ choice: side, stamp: shown === "null" ? stopped.files[0]!.stamp : `${PICTURE} ${shown}` });
  }
});

test("a picture that cannot be shown leaves its sizes and both presses", async ({ page }) => {
  await openStopped(page, { stopped: onlyOf("every shape", PICTURE, { sides: { ours: 9_000_000, theirs: 55_000 } }), picture: undefined });
  await expect(inPane(page, PICTURE)).toContainText("This branch, 9 MB");
  await expect(inPane(page, PICTURE)).toContainText("Other side, 55 kB");
  await expect(inPane(page, PICTURE).getByRole("img")).toHaveCount(0);
  await expect(inPane(page, PICTURE).getByRole("button", { name: /^Use / })).toHaveCount(2);
});

test("a file fixed in an editor is read again by itself, and only Git's fresh answer makes the merge ready", async ({ page }) => {
  await openStopped(page, { stopped: onlyOf("every shape", PAGE) });
  await inPane(page, PAGE).getByRole("button", { name: "Open the file in your editor" }).click();
  expect(await repositoryCalls(page, "git_open_in_editor")).toHaveLength(1);
  // One mark was deleted by hand: the file is shown as it stands, never one side under the other's name.
  await mergeNow(page, {
    stopped: onlyOf("every shape", PAGE, { stamp: "one mark left", places: 0 }),
    lines: [{ path: PAGE, stamp: "one mark left", form: "asItStands", lines: ["=======", "bank", ">>>>>>> side"], shown: 3, total: 3 }],
  });
  await comeToFront(page);
  await expect(inPane(page, PAGE)).toContainText(">>>>>>> side");
  await expect(inPane(page, PAGE).getByTestId("git-side")).toHaveCount(0);
  await expect(finish(page)).toHaveAttribute("aria-disabled", "true");

  await expect(howTo(page, PAGE)).toBeVisible();

  const settled = onlyOf("all settled", PAGE);
  await mergeNow(page, { stopped: settled, finishes: { answer: finishComesTo("all settled") } });
  await nowAnswers(page, changesWith([{ ...inConflict(PAGE), added: 2, removed: 1, stamp: settled.files[0]!.stamp }], { branch: "main", operation: "merge" }));
  await comeToFront(page);
  await expect(conflictRow(page, PAGE)).toContainText("Resolved");
  // It is read now as any changed file: what it adds to this branch and takes from it.
  await expect(howTo(page, PAGE)).toHaveCount(0);
  await expect(inPane(page, PAGE).getByTestId("changed-lines")).toBeVisible();
  await expect(inPane(page, PAGE)).toContainText("+2");
  await expect(place(page)).toContainText("Commits the resolved files and the rest of the merge.");
  await finish(page).click();
  await expect(page.getByTestId("git-commit-made")).toHaveText(/^Merge finished\.\s*View commit$/);
  expect(await repositoryCalls(page, "git_merge_finish")).toEqual([expect.objectContaining({ files: [{ path: PAGE, stamp: `stamp of ${PAGE}` }] })]);
  await expect(place(page)).toHaveCount(0);
});

test.describe("the bar and the list leave a merge at once, however long the bar's read takes", () => {
  const settled = () => onlyOf("all settled", PAGE);
  const ends: [string, () => Parameters<typeof openStopped>[1], (page: Page) => Promise<void>, string, string][] = [
    ["finished", () => ({ stopped: settled(), finishes: { answer: finishComesTo("all settled") } }), (page) => finish(page).click(), "git-commit-made", "Merge finished."],
    [
      "aborted",
      () => ({ stopped: settled(), asks: abortAsks("an edit on top of the merge"), aborts: abortComesTo("an edit on top of the merge") }),
      async (page) => {
        await abort(page).click();
        await question(page).getByTestId("git-abort-confirm").click();
      },
      "git-merge-aborted",
      "Merge aborted.",
    ],
  ];
  for (const [name, answers, end, place, words] of ends) {
    test(name, async ({ page }) => {
      await openStopped(page, answers());
      await expect(page.getByTestId("git-bar")).toContainText("Merge not finished");
      await page.evaluate(() => {
        const { __TAURI_INTERNALS__: internals } = window as unknown as { __TAURI_INTERNALS__: { invoke(command: string, args?: unknown): Promise<unknown> } };
        const answer = internals.invoke.bind(internals);
        internals.invoke = async (command, args) => {
          if (command === "git_status") await new Promise((resolve) => setTimeout(resolve, 600));
          return answer(command, args);
        };
        const seen = new Set<string>();
        (window as unknown as { __seen: Set<string> }).__seen = seen;
        const look = () => {
          const bar = document.querySelector('[data-testid="git-bar"]')?.textContent?.includes("Merge not finished") ? "bar merges" : "bar is done";
          seen.add(`${bar}, ${document.querySelector('[data-testid="git-conflict-row"]') ? "list merges" : "list is done"}`);
          requestAnimationFrame(look);
        };
        look();
      });
      await end(page);
      await expect(page.getByTestId(place)).toContainText(words);
      expect(await page.evaluate(() => [...(window as unknown as { __seen: Set<string> }).__seen])).toEqual(["bar merges, list merges", "bar is done, list is done"]);
    });
  }
});

test.describe("Finish that makes no commit says why beside the press, and the merge stands", () => {
  const cases: [string, NonNullable<MergeAnswers["finishes"]>, string[]][] = [
    ["a hook refuses", { answer: commitAnswer("refused by a hook", { output: ["the subject is too long"] }) }, ["the subject is too long"]],
    ["a file still holds its marks", { answer: { state: "notReady", paths: [PAGE] } }, ["Not finished. Still unresolved: orders.md"]],
    ["a file changed since", { answer: { state: "changed", paths: [PAGE] } }, ["orders.md"]],
    ["the repository names a filter", { error: `git-repository-filter: ${PICTURE}` }, [PICTURE, "terminal"]],
  ];
  for (const [name, finishes, words] of cases) {
    test(name, async ({ page }) => {
      await openStopped(page, { stopped: stoppedAt("all settled"), finishes });
      await finish(page).click();
      for (const word of words) await expect(place(page).getByRole("alert").first()).toContainText(word);
      await expect(page.getByTestId("git-conflict-row")).toHaveCount(6);
      await expect(finish(page)).not.toHaveAttribute("aria-disabled", "true");
    });
  }

  test("the files are read again before a refusal speaks, so it never stands beside a file that looks settled", async ({ page }) => {
    await openStopped(page, { stopped: stoppedAt("all settled"), finishes: { answer: { state: "notReady", paths: [PAGE, "src/both.ts"] } } });
    await page.evaluate((path) => {
      const held = window as unknown as { __disagreed: boolean };
      held.__disagreed = false;
      new MutationObserver(() => {
        const says = document.querySelector('[data-testid="git-stopped"]')?.textContent?.includes("unresolved: orders.md");
        const isSettled = document.querySelector(`[data-testid="git-conflict-row"][data-path="${path}"]`)?.hasAttribute("data-settled");
        if (says && isSettled) held.__disagreed = true;
      }).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
    }, PAGE);
    await mergeNow(page, { stopped: stoppedAt("some settled") });
    await finish(page).click();
    await expect(place(page).getByRole("alert").first()).toContainText("Not finished. Still unresolved: orders.md, both.ts");
    await expect(conflictRow(page, PAGE)).not.toHaveAttribute("data-settled");
    expect(await page.evaluate(() => (window as unknown as { __disagreed: boolean }).__disagreed)).toBe(false);
  });

  test("a file that no list here holds is named all the same", async ({ page }) => {
    await openStopped(page, { stopped: stoppedAt("all settled"), finishes: { answer: { state: "notReady", paths: ["docs/unlisted.md"] } } });
    await finish(page).click();
    await expect(place(page).getByRole("alert").first()).toContainText("Not finished. Still unresolved: unlisted.md");
  });

  test("the merge ended elsewhere, and the screen shows that without a failure", async ({ page }) => {
    await openStopped(page, { stopped: stoppedAt("all settled"), finishes: { answer: { state: "changed", paths: [] } } });
    await mergeNow(page, { stopped: null });
    await nowAnswers(page, recordedChanges("nothing changed"));
    await finish(page).click();
    await expect(place(page)).toHaveCount(0);
    await expect(page.getByTestId("git-repository").getByRole("alert")).toHaveCount(0);
  });

  test("its hooks can be stopped", async ({ page }) => {
    await openStopped(page, { stopped: stoppedAt("all settled"), finishes: { untilStopped: commitAnswer("stopped") } });
    await finish(page).click();
    await page.getByTestId("git-commit-stop").click();
    await expect(place(page).getByRole("alert").first()).toContainText("Stopped");
    await expect(finish(page)).not.toHaveAttribute("aria-disabled", "true");
  });
});

test("Abort names every file whose edits go, waits for a yes, and gives back what it could hold", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("all settled"), asks: abortAsks("an edit on top of the merge"), aborts: abortComesTo("an edit on top of the merge") });
  await abort(page).click();
  const lost = question(page).getByText("Anything you resolved or edited in 5 conflicted files goes, and cannot be recovered.", { exact: true });
  await expect(lost).toBeVisible();
  await expect(question(page).getByText(/cannot be recovered/)).toHaveCount(1);
  const kept = question(page).getByText(/^In 1 file merged without conflicts/);
  const inkOf = (at: Locator) => at.evaluate((element) => getComputedStyle(element).color);
  expect(await inkOf(lost)).not.toBe(await inkOf(kept));
  // Everything the question is not about steps back, and comes forward again with the answer.
  const beside = [page.getByTestId("git-conflicts"), page.getByRole("heading", { name: "6 files in conflict" }), page.getByTestId("git-lines")];
  for (const each of beside) expect(await opacityOf(each)).toBeCloseTo(0.4);
  expect(await opacityOf(question(page))).toBe(1);
  for (const name of ["cover.png", "orders.md", "both.ts", "ours-gone.ts", "theirs-gone.ts"]) await expect(question(page).getByText(name, { exact: true })).toBeVisible();
  await expect(question(page)).toContainText("In 1 file merged without conflicts, your later edits go. You can put them back until you close Atlas.");
  await expect(question(page).getByText("clean.ts", { exact: true })).toBeVisible();
  await expect(question(page).getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(question(page)).toHaveCount(0);
  await expect(abort(page)).toBeFocused();
  for (const each of beside) expect(await opacityOf(each)).toBe(1);
  expect(await repositoryCalls(page, "git_merge_abort")).toEqual([]);

  await abort(page).click();
  await question(page).getByTestId("git-abort-confirm").click();
  const done = page.getByTestId("git-merge-aborted");
  await expect(done).toContainText("Merge aborted.");
  await expect(done).toContainText("the merge's changes included");
  const back = done.getByRole("button", { name: "Put back your edits in 1 file" });
  await expect(back).toBeFocused();
  await nowAnswers(page, changesWith([rowLike("src/app.ts", CLEAN)], { branch: "main" }));
  await back.click();
  await expect(done).toHaveCount(0);
  await expect(inPane(page, CLEAN)).toContainText("clean.ts is back as it was.");
  expect((await repositoryCalls(page, "git_put_back")).map(({ putBack }) => putBack)).toEqual([1]);
});

test("Abort where everything can be put back says nothing of a loss", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("all settled"), asks: { state: "asks", question: "question", conflicted: [], kept: [CLEAN] } });
  await abort(page).click();
  await expect(question(page).getByText("clean.ts", { exact: true })).toBeVisible();
  await expect(question(page)).not.toContainText("cannot be recovered");
});

test("edits that came to newer text are not put back, and the press stays", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("all settled"), asks: abortAsks("an edit on top of the merge"), aborts: abortComesTo("an edit on top of the merge") }, { putBack: [putBackComesTo("changed since")] });
  await abort(page).click();
  await question(page).getByTestId("git-abort-confirm").click();
  await page.getByTestId("git-merge-aborted").getByRole("button").click();
  await expect(said(page)).toContainText("Not put back. clean.ts has newer changes.");
  await expect(page.getByTestId("git-merge-aborted").getByRole("button")).toBeVisible();
});

test("Abort that has to wait says so, names every file and only closes", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("every shape"), asks: { state: "waits", paths: ["brought.txt", "notes.md"] } });
  await abort(page).click();
  await expect(question(page).getByRole("alert")).toContainText("First copy these files elsewhere");
  await expect(question(page).getByRole("heading")).toHaveText("This merge cannot be aborted yet");
  await expect(question(page).getByRole("listitem")).toHaveText(["brought.txt", "notes.md"]);
  await expect(question(page).getByRole("button")).toHaveText(["Close"]);
  await question(page).getByRole("button", { name: "Close" }).click();
  await expect(abort(page)).toBeFocused();
});

test.describe("Abort that does not go through leaves the merge as it was read again", () => {
  const cases: [string, MergeAnswers["aborts"], string[]][] = [
    ["the files changed", abortComesTo("a file changed since"), ["Not aborted."]],
    ["Git refuses", abortComesTo("Git refuses"), ["Everything is as it was.", "error: could not do it"]],
    ["another Git holds the lock", abortComesTo("another Git holds the lock"), ["Git"]],
    ["not all of it came back", abortComesTo("the index cannot be put back"), ["These files are not as they were: mine.txt", "index.lock': File exists."]],
  ];
  for (const [name, aborts, words] of cases) {
    test(name, async ({ page }) => {
      await openStopped(page, { stopped: stoppedAt("all settled"), asks: abortAsks("all settled"), aborts });
      await abort(page).click();
      // What Git says by then: a failed abort may leave a file open again.
      await mergeNow(page, { stopped: stoppedAt("some settled") });
      await question(page).getByTestId("git-abort-confirm").click();
      for (const word of words) await expect(place(page).getByRole("alert").first()).toContainText(word);
      await expect(finish(page)).toHaveAttribute("aria-disabled", "true");
      await expect(place(page)).toContainText("Resolve 2 more files to finish.");
      await expect(abort(page)).toBeFocused();
    });
  }
});

test("a side that takes an edit says so and gives it back, and the file is open again", async ({ page }) => {
  await openStopped(page, { stopped: onlyOf("every shape", THEIRS_GONE), settles: { "*": [settleComesTo("an edited file")] } });
  await inPane(page, THEIRS_GONE).getByRole("button", { name: /^Delete the file/ }).click();
  await expect(said(page)).toContainText("The edits this replaced can be put back until you close Atlas.");
  await expect(finish(page)).not.toHaveAttribute("aria-disabled", "true");
  await said(page).getByRole("button", { name: "Put back" }).click();
  await expect(said(page)).toContainText("theirs-gone.ts is back as it was.");
  await expect(conflictRow(page, THEIRS_GONE)).toContainText("Deleted on the other side");
  await expect(finish(page)).toHaveAttribute("aria-disabled", "true");
});

test("a side that would take an edit nothing can hold asks first", async ({ page }) => {
  await openStopped(page, { stopped: onlyOf("every shape", PICTURE), settles: { "*": [settleComesTo("no room to hold it"), settleComesTo("no room to hold it"), { state: "settled", putBack: null }] } });
  const asks = page.getByTestId("git-settle-asks");
  const ours = inPane(page, PICTURE).getByTestId("git-sides").getByRole("button", { name: /^Use this branch's file/ });
  const besides = async () => (await inPane(page, PICTURE).getByTestId("git-sides").locator("figcaption").first().boundingBox())!;
  const before = await besides();
  await ours.click();
  await expect(asks.getByRole("heading")).toHaveText("Use this branch's file?");
  await expect(asks).toContainText("The edits in this file go, and cannot be recovered.");
  // The question has the choice now; the room of the presses stays.
  await expect(inPane(page, PICTURE).getByTestId("git-sides").getByRole("button")).toHaveCount(0);
  const during = await besides();
  expect([during.width, during.height]).toEqual([before.width, before.height]);
  await expect(asks.getByRole("button", { name: "Cancel" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(ours).toBeFocused();
  await ours.click();
  await asks.getByRole("button", { name: "Use this branch's file" }).click();
  await expect(conflictRow(page, PICTURE)).toHaveAttribute("data-settled", "ours");
  await expect(ours).toBeFocused();
  expect((await repositoryCalls(page, "git_conflict_settle")).map(({ replace }) => replace)).toEqual([undefined, undefined, true]);
});

test("a question about a file in conflict ends with its merge, and does not stand again in the next", async ({ page }) => {
  const stopped = onlyOf("every shape", PICTURE);
  await openStopped(page, { stopped, settles: { "*": [settleComesTo("no room to hold it")] } });
  const column = page.getByTestId("git-column");
  const asks = page.getByTestId("git-settle-asks");
  await inPane(page, PICTURE).getByRole("button", { name: /^Use this branch's file/ }).click();
  await expect(asks).toBeVisible();
  await expect.poll(() => opacityOf(column)).toBeLessThan(1);

  // In a terminal: git merge --abort, then an edit.
  await mergeNow(page, { stopped: null });
  await nowAnswers(page, changesWith([brought(CLEAN)], { branch: "main" }));
  await comeToFront(page);
  await expect(page.getByTestId("git-commit-place")).toBeVisible();
  await expect.poll(() => opacityOf(column)).toBe(1);

  await mergeNow(page, { stopped });
  await nowAnswers(page, during(stopped));
  await comeToFront(page);
  await expect(inPane(page, PICTURE).getByRole("button", { name: /^Use this branch's file/ })).toBeVisible();
  await expect(asks).toHaveCount(0);
  await expect.poll(() => opacityOf(column)).toBe(1);
});

test("the question of Abort ends with its merge too", async ({ page }) => {
  const stopped = stoppedAt("all settled");
  await openStopped(page, { stopped, asks: abortAsks("an edit on top of the merge") });
  await abort(page).click();
  await expect(question(page)).toBeVisible();
  await mergeNow(page, { stopped: null });
  await nowAnswers(page, changesWith([brought(CLEAN)], { branch: "main" }));
  await comeToFront(page);
  await expect(page.getByTestId("git-commit-place")).toBeVisible();
  await mergeNow(page, { stopped });
  await nowAnswers(page, during(stopped));
  await comeToFront(page);
  await expect(abort(page)).toBeVisible();
  await expect(question(page)).toHaveCount(0);
});

test.describe("a side that was not taken says why under the file", () => {
  for (const [state, words] of [
    ["a file changed since", "Nothing was done. cover.png changed after it was shown."],
    ["another Git holds the lock", "Git"],
    ["the index cannot be put back", "Could not finish. These files are not as they were: a.txt"],
  ] as const) {
    test(state, async ({ page }) => {
      await openStopped(page, { stopped: onlyOf("every shape", PICTURE), settles: { "*": [settleComesTo(state)] } });
      await inPane(page, PICTURE).getByRole("button", { name: /^Use this branch's file/ }).click();
      await expect(said(page)).toHaveRole("alert");
      await expect(said(page)).toContainText(words);
      await expect(finish(page)).toHaveAttribute("aria-disabled", "true");
    });
  }
});

test("a Pull that ends in a conflict says so in plain words, until the next act", async ({ page }) => {
  const stopped = stoppedAt("every shape");
  await installGitBridge(page, { status: { behind: 1 }, pull: { error: "pull-conflict: Auto-merging src/app.ts", ms: 400 } });
  await answerRepository(page, { changes: [changesWith([], { branch: "main" })] });
  await answerDiscards(page, { asks: {}, comesTo: {} });
  await answerMerge(page, { stopped: null });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-pull").click();
  await mergeNow(page, { stopped });
  await nowAnswers(page, during(stopped));
  const banner = page.getByTestId("git-answer");
  await expect(banner).toHaveText(/^The pull ran into a conflict\..*press Finish merge\.$/);
  await expect(place(page)).toBeVisible();

  await openFile(page, PICTURE);
  await expect(banner).toBeVisible();
  await inPane(page, PICTURE).getByRole("button", { name: /^Use the other side's file/ }).click();
  await expect(conflictRow(page, PICTURE)).toHaveAttribute("data-settled", "theirs");
  await expect(banner).toHaveCount(0);
});

test("a merge Atlas cannot abort offers the command of a terminal in its place", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("a Git before 2.38") });
  await expect(abort(page)).toHaveCount(0);
  await expect(place(page)).toContainText("Atlas needs Git 2.38 or later to abort a merge.");
  await expect(place(page).locator("code")).toHaveText("git merge --abort");
  await expect(finish(page)).not.toHaveAttribute("aria-disabled", "true");
  await mergeNow(page, { stopped: stoppedAt("a merge of two branches at once") });
  await comeToFront(page);
  await expect(place(page)).toContainText("Atlas cannot abort a merge of several branches.");
  await expect(place(page)).toContainText("Merging first, second into main.");
  // With no branch checked out there is no second name, and no half sentence.
  await nowAnswers(page, { ...during(stoppedAt("a merge of two branches at once")), branch: null, detached: true });
  await comeToFront(page);
  await expect(place(page)).not.toContainText("Merging");
  await expect(place(page)).toContainText("first, second");
});

test("a rebase is named with its two sides and commands, and nothing here settles or commits it", async ({ page }) => {
  const rebase = stoppedAt("rebase");
  await openStopped(page, { stopped: { ...rebase, sides: { ...rebase.sides!, here: { ...rebase.sides!.here, already: 1 } } }, lines: conflictLines("rebase") });
  await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  await expect(place(page)).toContainText("Rebase not finished");
  await expect(place(page).locator("code")).toHaveText(["git rebase --continue", "git rebase --abort"]);
  // The two differ only at their end, so at the narrowest window neither is cut.
  await page.setViewportSize({ width: 1040, height: 720 });
  const cut = await place(page).locator("code").evaluateAll((all) => all.filter((each) => each.scrollWidth > each.clientWidth || each.getBoundingClientRect().right > each.closest("[data-testid=git-stopped]")!.getBoundingClientRect().right).length);
  expect(cut).toBe(0);
  const sides = inPane(page, "shared.txt").getByTestId("git-side");
  await expect(sides.first()).toContainText("Already here");
  await expect(sides.first()).toContainText("side and 1 commit already rebased");
  await expect(sides.last()).toContainText("main, 86f13ef (ours)");
  await place(page).getByRole("button", { name: "Copy the abort command" }).click();
  await expect(place(page)).toContainText("Copied");
  expect(await page.evaluate(() => navigator.clipboard.readText())).toBe("git rebase --abort");
  await expect(finish(page)).toHaveCount(0);
  await expect(page.getByTestId("git-commit")).toHaveCount(0);
  // Saving settles nothing here, so nothing promises that it does.
  await expect(howTo(page, "shared.txt")).toHaveCount(0);
});

test("the files merged without a conflict open from their one row, with their lines and without ticks", async ({ page }) => {
  const many = Array.from({ length: 400 }, (_, at) => `src/many/file-${String(at).padStart(3, "0")}.ts`);
  await openStopped(page, { stopped: stoppedAt("every shape", { clean: 412, cleanPaths: many }) });
  const group = page.getByTestId("git-merged-clean");
  await expect(group).toHaveText("412 files merged without conflicts");
  await expect(page.getByTestId("git-file-row")).toHaveCount(0);
  await group.click();
  const first = page.locator(`[data-testid="git-file-row"][data-path="${many[0]}"]`);
  await expect(first).toBeVisible();
  // Only those near the screen are drawn.
  expect(await page.getByTestId("git-file-row").count()).toBeLessThan(80);
  await expect(first.getByRole("checkbox")).toHaveCount(0);
  await first.getByRole("button").click();
  await expect(inPane(page, many[0]!).getByTestId("changed-lines")).toBeVisible();
  await expect(page.getByTestId("git-repository")).toContainText("and 12 more");
});

test("the person's own changes beside a merge are listed, and Finish names the staged ones", async ({ page }) => {
  const own = [
    rowLike("src/app.ts", "src/mine-edited.ts"),
    rowLike("src/new.ts", "src/mine-new.ts"),
    rowLike("src/app.ts", "src/mine-staged.ts", { staged: "whole", leftOut: "staged", startsTicked: false }),
  ];
  await openStopped(page, { stopped: stoppedAt("all settled"), finishes: { answer: finishComesTo("all settled") } }, { rows: own });
  const group = page.getByTestId("git-merge-others");
  await expect(group).toHaveText("3 other changes of yours");
  await expect(group).toHaveAttribute("aria-expanded", "true");
  const row = (path: string) => page.locator(`[data-testid="git-file-row"][data-path="${path}"]`);
  await expect(row("src/mine-staged.ts")).toContainText("Goes into the merge");
  await expect(row("src/mine-edited.ts")).toContainText("Left out");
  await expect(row("src/mine-new.ts")).toContainText("New");
  await expect(row("src/mine-new.ts")).toContainText("Left out");
  await expect(page.getByTestId("git-repository").getByRole("checkbox")).toHaveCount(0);
  await expect(place(page)).toContainText("Also goes in, staged by you or another program: mine-staged.ts");
  await expect(place(page)).not.toContainText("the rest of the merge");

  await row("src/mine-edited.ts").getByRole("button").click();
  await expect(inPane(page, "src/mine-edited.ts").getByTestId("changed-lines")).toBeVisible();
  await expect(inPane(page, "src/mine-edited.ts").getByRole("button", { name: /Discard/ })).toHaveCount(0);
  await group.click();
  await expect(row("src/mine-staged.ts")).toHaveCount(0);

  await finish(page).click();
  await expect(page.getByTestId("git-commit-made")).toContainText("Merge finished.");
  expect(await repositoryCalls(page, "git_merge_finish")).toHaveLength(1);
});

test("a file staged after the page was read stops Finish once, with its name in view", async ({ page }) => {
  const stopped = stoppedAt("all settled");
  const mine = rowLike("src/app.ts", "src/mine.ts");
  await openStopped(page, { stopped, finishes: { answer: finishComesTo("all settled") } }, { rows: [mine] });
  await expect(page.getByTestId("git-merge-others")).toHaveText("1 other change of yours");
  await expect(page.getByTestId("git-merge-others")).toHaveAttribute("aria-expanded", "false");
  await expect(place(page)).toContainText("Commits the resolved files and the rest of the merge.");

  await nowAnswers(page, during(stopped, [{ ...mine, staged: "whole", leftOut: "staged", startsTicked: false }]));
  await finish(page).click();
  await expect(place(page)).toContainText("Also goes in, staged by you or another program: mine.ts");
  await expect(finish(page)).not.toHaveAttribute("aria-disabled", "true");
  expect(await repositoryCalls(page, "git_merge_finish")).toEqual([]);

  await finish(page).click();
  await expect(page.getByTestId("git-commit-made")).toContainText("Merge finished.");
});

test("where the merge's own files are not all named, Finish says that all that is staged goes in", async ({ page }) => {
  const stopped = stoppedAt("all settled", { clean: 5_001 });
  await openStopped(page, { stopped }, { rows: [rowLike("src/app.ts", "src/mine.ts", { staged: "whole", leftOut: "staged" })] });
  await expect(place(page)).toContainText("Commits the resolved files, the rest of the merge, and anything else staged.");
  await expect(page.getByTestId("git-merge-others")).toHaveCount(0);
});

test("words typed before a merge, and an open question, stand after the screen was left", async ({ page }) => {
  await openStopped(page, { stopped: stoppedAt("all settled"), asks: abortAsks("an edit on top of the merge"), aborts: { state: "aborted", putBack: null, kept: [] }, then: changesWith([rowLike("src/app.ts", "src/app.ts")], { branch: "main" }) });
  const clean = changesWith([rowLike("src/app.ts", "src/app.ts")], { branch: "main" });
  // The words were written before a Pull stopped on a conflict.
  await mergeNow(page, { stopped: null });
  await nowAnswers(page, clean);
  await comeToFront(page);
  await page.getByTestId("git-commit-title").fill("Say what changed");
  await mergeNow(page, { stopped: stoppedAt("all settled") });
  await nowAnswers(page, during(stoppedAt("all settled")));
  await comeToFront(page);
  await abort(page).click();
  await expect(question(page)).toBeVisible();

  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(question(page)).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(question(page)).toContainText("clean.ts");
  await question(page).getByTestId("git-abort-confirm").click();
  await expect(page.getByTestId("git-commit-title")).toHaveValue("Say what changed");
  await expect(page.getByTestId("git-commit-place")).toContainText("Merge aborted.");
});
