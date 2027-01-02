import { expect, test, type Page } from "@playwright/test";

import { chooseDesktopFolder, DESKTOP_VAULT_ROOT, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { goToPlace, installGitBridge } from "./git-bridge";
import {
  answerRepository, changesWith, comeBackFromTerminal, comeToFront, linesLike, manyRows, commitLike, nowAnswers, nowStandsOn, recordedChanges, repositoryCalls, rowLike, type RepositoryAnswers,
} from "./repository-answers";

/** Changes and History: what is not committed, what goes into the next commit, and the past in its own list. */

const SECOND_FOLDER = "/Users/probe/second-folder";

async function openRepository(page: Page, answers: RepositoryAnswers): Promise<void> {
  await installGitBridge(page, { status: { ahead: 0 } }, { folders: { [SECOND_FOLDER]: { "note.md": "# Note\n" } } });
  await answerRepository(page, answers);
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("git-repository")).toBeVisible();
}

const fileRow = (page: Page, path: string) => page.locator(`[data-testid="git-file-row"][data-path="${path}"]`);
const tickOf = (page: Page, path: string) => fileRow(page, path).getByRole("checkbox");
const commit = (page: Page) => page.getByTestId("git-commit");

/** Past commits like a recorded one, newest first, `count` in one day. */
const commits = (count: number) =>
  Array.from({ length: count }, (_, i) => ({
    hash: String(count - i).padStart(40, "a"),
    shortHash: String(count - i).padStart(8, "a"),
    subject: `fix(shop): change ${count - i}`,
    author: i % 50 === 0 ? "Someone Else" : "Me",
    isoTime: new Date(Date.UTC(2026, 10, 20, 12, 0, 0) - i * 60_000).toISOString(),
    merge: false,
    brought: null,
    broughtBy: null,
    pullRequestTitle: null,
    tags: [],
  }));

// A word another change removed shows as its key; neither the types nor the unit tests notice.
test.afterEach(async ({ page }) => {
  expect(await page.locator("body").innerHTML()).not.toContain("atlasGit.");
});

test("5,000 files are listed at once, few of them drawn, and a tick out of sight is kept", async ({ page }) => {
  const rows = manyRows(5_000);
  await openRepository(page, { changes: [changesWith(rows, { total: 12_406 })] });
  await expect(fileRow(page, rows[0]!.path)).toBeVisible();
  await expect(page.getByRole("heading", { name: "12,406 files" })).toBeVisible();
  await expect(commit(page)).toHaveText("Commit 5,000 files");

  await tickOf(page, rows[2]!.path).click();
  await expect(commit(page)).toHaveText("Commit 4,999 files");
  const column = page.getByTestId("git-column");
  const drawn = () => page.getByTestId("git-file-row").count();
  expect(await drawn()).toBeLessThanOrEqual(200);

  await column.evaluate((el) => el.scrollTo(0, 70_000));
  await expect(fileRow(page, rows[2]!.path)).toHaveCount(0);
  expect(await drawn()).toBeLessThanOrEqual(200);
  await expect(commit(page)).toHaveText("Commit 4,999 files");

  await column.evaluate((el) => el.scrollTo(0, 0));
  await expect(tickOf(page, rows[2]!.path)).not.toBeChecked();
  await expect(tickOf(page, rows[1]!.path)).toBeChecked();
});

test("a file that arrives after the choice began does not join the commit", async ({ page }) => {
  const rows = ["src/a.ts", "src/b.ts", "src/c.ts"].map((path) => rowLike("src/app.ts", path));
  await openRepository(page, { changes: [changesWith(rows)] });
  await tickOf(page, "src/b.ts").click();
  await expect(commit(page)).toHaveText("Commit 2 files");

  // Under a pointer no row moves; the file is listed once the pointer has left.
  const late = changesWith([...rows, rowLike("src/new.ts", "src/d.ts")]);
  await nowAnswers(page, late);
  const reads = (await repositoryCalls(page, "git_repository_changes")).length;
  await comeToFront(page);
  await expect.poll(async () => (await repositoryCalls(page, "git_repository_changes")).length).toBeGreaterThan(reads);
  await expect(fileRow(page, "src/d.ts")).toHaveCount(0);
  await page.mouse.move(900, 20);
  await expect(fileRow(page, "src/d.ts")).toBeVisible();
  await expect(tickOf(page, "src/d.ts")).not.toBeChecked();
  await expect(commit(page)).toHaveText("Commit 2 files");

  await tickOf(page, "src/d.ts").click();
  await expect(commit(page)).toHaveText("Commit 3 files");
  // Leaving the screen and coming back keeps the choice.
  await page.getByTestId("app-nav-rail-item-map").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(commit(page)).toHaveText("Commit 3 files");
  await expect(tickOf(page, "src/b.ts")).not.toBeChecked();
});

test("a folder chosen on this screen shows its files as they are, with the pointer resting where the menu was", async ({ page }) => {
  const holding = (...paths: string[]) => changesWith(paths.map((path) => rowLike("src/app.ts", path)));
  await openRepository(page, { changes: [holding("src/a.ts")], readMs: 300 });
  await expect(fileRow(page, "src/a.ts")).toBeVisible();
  const at = (await fileRow(page, "src/a.ts").boundingBox())!;

  const choose = async (folder: string, now: ReturnType<typeof holding>) => {
    await chooseDesktopFolder(page, folder);
    // From the second folder on tabs stand where its chip stood; the same menu opens under both.
    await page.keyboard.press("ControlOrMeta+o");
    await nowAnswers(page, now);
    await page.getByTestId("vault-switch-pick-other").click();
    // The menu lies over the list, so what it leaves under the pointer is a file.
    await page.mouse.move(at.x + 60, at.y + 10);
    await expect(page.getByTestId("git-repository")).toHaveAttribute("data-folder", folder);
  };
  await choose(SECOND_FOLDER, holding("lib/b.ts", "lib/c.ts"));
  await expect(fileRow(page, "lib/b.ts")).toBeVisible();
  await expect(fileRow(page, "src/a.ts")).toHaveCount(0);

  await choose(DESKTOP_VAULT_ROOT, holding("src/a.ts", "src/late.ts"));
  await expect(fileRow(page, "src/late.ts")).toBeVisible();
  await choose(SECOND_FOLDER, holding("lib/c.ts"));
  await expect(fileRow(page, "lib/b.ts")).toHaveCount(0);
});

test("only the files that stay out are listed on request, and ticking one keeps it in view", async ({ page }) => {
  await openRepository(page, { changes: [recordedChanges("every kind")] });
  await page.getByTestId("git-left-out-only").click();
  await expect(fileRow(page, "src/app.ts")).toHaveCount(0);
  await expect(fileRow(page, ".env")).toBeVisible();
  await expect(tickOf(page, "tools/worktree")).toHaveCount(0);

  await tickOf(page, "video.mov").click();
  await expect(tickOf(page, "video.mov")).toBeChecked();
  await page.getByTestId("git-left-out-only").click();
  await expect(fileRow(page, "src/app.ts")).toBeVisible();
});

test("the box over the list keeps its dash when a press ticks all but a file left out on purpose", async ({ page }) => {
  const rows = [rowLike("src/app.ts", "src/a.ts"), rowLike("src/app.ts", "src/b.ts"), rowLike("src/app.ts", ".env", { leftOut: "secret", startsTicked: false })];
  await openRepository(page, { changes: [changesWith(rows)] });
  const all = page.getByTestId("git-tick-all");
  await tickOf(page, "src/b.ts").click();
  await expect(commit(page)).toHaveText("Commit 1 file");
  await all.click();
  await expect(commit(page)).toHaveText("Commit 2 files");
  await expect(all).toBeChecked({ indeterminate: true });
});

test("before the first commit only the files that go in are counted", async ({ page }) => {
  const rows = [rowLike("src/new.ts", "src/a.ts"), rowLike("src/new.ts", "src/b.ts"), rowLike("src/new.ts", ".env", { leftOut: "secret", startsTicked: false })];
  await openRepository(page, { changes: [changesWith(rows, { head: null })], commits: [] });
  await expect(commit(page)).toHaveText("Commit 2 files");
  // The history says that there is none, and has nothing to search.
  await goToPlace(page, "history");
  const says = page.getByTestId("git-column").getByRole("status");
  await expect(says).toContainText("No commits in this repository yet.");
  await expect(page.getByTestId("git-commit-search")).toHaveCount(0);
  await goToPlace(page, "changes");
  await nowAnswers(page, { ...changesWith([], { head: null }), total: 0 });
  await comeBackFromTerminal(page);
  await expect(says).toHaveText("No commits in this repository yet. Changed files will appear here.");
});

test("the list is one stop of the keyboard: arrows move, Space ticks", async ({ page }) => {
  const rows = manyRows(300);
  await openRepository(page, { changes: [changesWith(rows)] });
  await page.getByRole("searchbox", { name: "File or document name" }).focus();
  await page.keyboard.press("Tab");
  await expect(fileRow(page, rows[0]!.path).getByRole("button")).toBeFocused();
  await page.keyboard.press("Space");
  await expect(tickOf(page, rows[0]!.path)).not.toBeChecked();

  await page.keyboard.press("End");
  await expect(fileRow(page, rows[299]!.path).getByRole("button")).toBeFocused();
  const row = (await fileRow(page, rows[299]!.path).boundingBox())!;
  const column = (await page.getByTestId("git-column").boundingBox())!;
  expect(row.y + row.height, "the last row stands whole over the column's foot").toBeLessThanOrEqual(column.y + column.height);
  await page.keyboard.press("Home");
  await expect(fileRow(page, rows[0]!.path).getByRole("button")).toBeFocused();
});

test("past commits come a page at a time, name only other people, and answer a search", async ({ page }) => {
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: commits(450), ownName: "Me" });
  const row = page.getByTestId("git-commit-row");
  await expect(row.filter({ hasText: "change 450" })).toContainText("Someone Else");
  await expect(row.filter({ hasText: "change 449" })).not.toContainText("Me");

  const column = page.getByTestId("git-column");
  await expect
    .poll(async () => {
      await column.evaluate((el) => el.scrollTo(0, el.scrollHeight));
      return row.last().textContent();
    })
    .toContain("change 1");
  expect(await row.count()).toBeLessThanOrEqual(200);

  // The field and the first row stay where they are while somebody types.
  await column.evaluate((el) => el.scrollTo(0, 0));
  await expect(row.filter({ hasText: "change 450" })).toBeInViewport();
  await page.getByTestId("git-commit-search-open").click();
  const search = page.getByTestId("git-commit-search");
  const field = (await search.boundingBox())!;
  const firstRow = (await row.first().boundingBox())!;
  await search.fill("Someone");
  await expect(page.locator("mark").first()).toHaveText("Someone");
  await expect(page.getByRole("status").filter({ hasText: "9 commits" })).toBeVisible();
  expect((await search.boundingBox())!).toEqual(field);
  expect((await row.first().boundingBox())!.y).toBe(firstRow.y);
  await search.fill("no such words");
  await expect(row).toHaveCount(0);
  await expect(page.getByText("no such words")).toBeVisible();
  expect((await search.boundingBox())!).toEqual(field);
});

/** A merge of `inner`, which GitHub named after its branch. */
const merge = (hash: string, title: string, inner: readonly unknown[], more: object = {}) => ({
  ...commits(1)[0]!, hash: hash.repeat(40), subject: `Merge pull request #7 from me/${hash}`, pullRequestTitle: title, merge: true, brought: inner.length, ...more,
});

test("the history is what landed, and a merge opens in place to the commits it brought", async ({ page }) => {
  const inner = commits(3);
  const whole = merge("d", "feat(shop): hold the stock", inner, { tags: ["v1.2.0"] });
  const single = merge("e", "fix: round the price", inner.slice(0, 1));
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: [whole, single], merged: { [whole.hash]: inner }, ownName: "Me" });
  const row = page.getByTestId("git-commit-row");
  await expect(row).toHaveCount(2);
  await expect(row.first()).toContainText("hold the stock");
  await expect(row.first()).toContainText("v1.2.0");
  await expect(row.nth(1).locator('[id$="-title"]')).toHaveText("round the price");
  await expect(row.first()).not.toContainText("Merge pull request");
  // One commit is the same change under another hash, so nothing opens.
  await expect(row.nth(1).getByTestId("git-merge-toggle")).toHaveCount(0);

  const inside = page.getByTestId("git-merged-row");
  await row.first().getByTestId("git-merge-toggle").click();
  await expect(inside).toHaveCount(3);
  const heading = page.getByTestId("git-commit-heading");
  await expect(heading, "opening it in place reads no commit").toHaveCount(0);
  await row.first().locator("[data-row-index]").click({ position: { x: 90, y: 12 } });
  await expect(heading).toContainText("hold the stock");
  await expect(heading, "what left the row stands on the page").toContainText("#7");
  await inside.nth(1).locator("[data-row-index]").click();
  await expect(page.getByTestId("git-commit-heading")).toContainText("change 2");

  // By keyboard: Left goes back to the merge and closes it, Right opens it, and the arrow down goes in.
  await page.keyboard.press("ArrowLeft");
  await expect(inside).toHaveCount(0);
  await expect(page.locator("[data-row-index='0']")).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowDown");
  await expect(inside.first().locator("[data-row-index]")).toBeFocused();

  // Another screen and back: the merge is still open.
  await page.getByTestId("app-nav-rail-item-map").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(inside).toHaveCount(3);
});

test("a search opens what it found, and the history comes back to it", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  const past = commits(120);
  const inner = commits(3).map((each, index) => ({ ...each, hash: `f${index}`.padEnd(40, "0"), subject: `fix(shop): step ${index} of the refund` }));
  const whole = merge("d", "feat(shop): refund an order", inner);
  const single = merge("e", "fix: refund once", inner.slice(0, 1).map((each) => ({ ...each, hash: "9".repeat(40), subject: "fix: refund once" })));
  await openRepository(page, {
    changes: [recordedChanges("nothing changed")],
    commits: [...past.slice(0, 80), whole, single, ...past.slice(80)],
    merged: { [whole.hash]: inner, [single.hash]: inner.slice(0, 1).map((each) => ({ ...each, hash: "9".repeat(40), subject: "fix: refund once" })) },
  });
  const column = page.getByTestId("git-column");
  const field = page.getByTestId("git-commit-search");
  const row = page.getByTestId("git-commit-row");
  await expect(row.first()).toBeVisible();

  // Nothing opened: the history stands where it stood.
  await column.evaluate((el) => el.scrollTo(0, 900));
  await field.fill("refund");
  // The merge of one commit and that commit are the same change.
  await expect(row).toHaveCount(5);
  await expect(row.first().getByTestId("git-merge-toggle")).toBeAttached();
  await expect(page.getByTestId("git-history-place"), "the days stay over what was found").toContainText("5 commits");
  await field.fill("");
  await expect.poll(() => column.evaluate((el) => el.scrollTop)).toBe(900);

  // Enter opens the first one found and leaves the typing where it is; Down goes on to the list.
  await field.fill("refund an order");
  await field.press("Enter");
  await expect(page.getByTestId("git-commit-heading")).toContainText("refund an order");
  await expect(field).toBeFocused();
  await field.press("ArrowDown");
  await expect(row.first().getByRole("button").first()).toBeFocused();
  await field.fill("");
  await expect(row.filter({ hasText: "refund an order" })).toBeInViewport();
  await expect(row.filter({ hasText: "refund an order" }).locator("[aria-current]")).toHaveCount(1);
});

test("while the history is scrolled, the day or the merge of the first row in view stays named", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  const day = (index: number) => `2026-12-${index < 40 ? "20" : "19"}T09:00:00+09:00`;
  const past = commits(80).map((each, index) => ({ ...each, isoTime: day(index) }));
  const inner = commits(30).map((each, index) => ({ ...each, hash: `f${index}`.padEnd(40, "0") }));
  const whole = merge("d", "feat(shop): refund an order", inner, { isoTime: day(0) });
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: [whole, ...past], merged: { [whole.hash]: inner } });
  const named = page.getByTestId("git-history-place");
  const column = page.getByTestId("git-column");
  await expect(named).toContainText("December 20");
  await page.getByTestId("git-merge-toggle").click();
  await expect(page.getByTestId("git-merged-row").first()).toBeVisible();
  await column.evaluate((el) => el.scrollTo(0, 400));
  await expect(named).toContainText("#7");
  await expect(named).toContainText("refund an order");
  await expect(named).toBeInViewport();
  await column.evaluate((el) => el.scrollTo(0, el.scrollHeight));
  await expect(named).toContainText("December 19");

  // A row the keyboard reaches is not left under it.
  await page.getByTestId("git-commit-row").last().locator("[data-row-index]").focus();
  for (let step = 0; step < 25; step += 1) await page.keyboard.press("ArrowUp");
  const line = (await named.boundingBox())!;
  await expect.poll(async () => (await page.locator("[data-row-index]:focus").boundingBox())!.y).toBeGreaterThanOrEqual(line.y + line.height - 1);
});

test("an opened commit says under which email it was made, and a long one leaves the date and the hash in the heading", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  const past = commits(3).map((each) => ({ ...each, author: "Jinan" }));
  const emails = ["mina@work.example", "jinan@home.example", "123456789+somebody-with-a-very-long-account-name-of-many-parts@users.noreply.a-hub-of-many-repositories.example"];
  const opened = past.map((each, at) => commitLike(each.hash, { ...each, authorEmail: emails[at]!, coAuthors: at === 2 ? ["Somebody Else With A Long Name"] : [] }));
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: past, opened });
  const facts = page.getByTestId("git-commit-facts");
  const email = facts.locator("[data-author-email]");
  for (const [at, words] of emails.entries()) {
    await page.getByTestId("git-commit-row").nth(at).locator("[data-row-index]").click();
    await expect(email).toHaveText(words);
    await expect(email).toBeVisible();
    await expect(facts.locator("time")).toBeInViewport({ ratio: 1 });
    await expect(facts.getByRole("button")).toBeInViewport({ ratio: 1 });
    const { room, ends, isCut } = await facts.evaluate((list) => ({
      room: list.getBoundingClientRect().right,
      ends: Math.max(...[...list.querySelectorAll("li, time, button")].map((part) => part.getBoundingClientRect().right)),
      isCut: ((each) => each.scrollWidth > each.clientWidth)(list.querySelector("[data-author-email]")!),
    }));
    expect(ends).toBeLessThanOrEqual(room);
    expect(isCut, words).toBe(at === 2);
  }
});

test("Back returns through the commits a person opened, and then to where they came from", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 900 });
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: commits(120) });
  const heading = page.getByTestId("git-commit-heading");
  const row = (words: string) => page.getByTestId("git-commit-row").filter({ hasText: words }).first();
  await expect(row("change 120")).toBeVisible();
  await expect(heading).toHaveCount(0);
  await row("change 117").getByRole("button").first().click();
  await expect(heading).toContainText("change 117");
  const column = page.getByTestId("git-column");
  await column.evaluate((el) => el.scrollTo(0, 1_700));
  await row("change 60").getByRole("button").first().click();
  await expect(heading).toContainText("change 60");

  // The commit before, with its row in view again.
  await page.goBack();
  await expect(heading).toContainText("change 117");
  await expect(row("change 117")).toBeInViewport();
  await page.goForward();
  await expect(heading).toContainText("change 60");
  await expect(row("change 60")).toBeInViewport();

  // A visit elsewhere is one step more, and the commit is still open after it.
  await page.getByRole("link", { name: /^(Review|리뷰)/ }).first().click();
  await expect(heading).toHaveCount(0);
  await page.goBack();
  await expect(heading).toContainText("change 60");
  await page.goBack();
  await expect(heading).toContainText("change 117");
  await page.goBack();
  await expect(heading, "the list alone, as it was at first").toHaveCount(0);
  expect(new URL(page.url()).searchParams.get("commit")).toBeNull();
});

test("the history comes back to a commit deep inside a large merge", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  const inner = commits(260).map((each, index) => ({ ...each, hash: String(index).padStart(40, "f"), subject: `fix(shop): part ${index} of the refund` }));
  const whole = merge("d", "feat(shop): refund an order", inner);
  const past = commits(120);
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: [...past.slice(0, 40), whole, ...past.slice(40)], merged: { [whole.hash]: inner } });
  const field = page.getByTestId("git-commit-search");
  await page.getByTestId("git-commit-search-open").click();
  // The second page of what the merge brought.
  await field.fill("part 249 of the refund");
  await field.press("Enter");
  await expect(page.getByTestId("git-commit-heading")).toContainText("part 249 of the refund");
  await field.fill("");
  const own = page.locator(`[data-commit="${inner[249]!.hash}"]`);
  await expect(own).toBeInViewport();
  await expect(own.locator("[aria-current]")).toHaveCount(1);

  // Back at the list, the scroll is the person's.
  const column = page.getByTestId("git-column");
  await column.evaluate((el) => el.scrollTo(0, 0));
  await expect(page.getByTestId("git-commit-row").first()).toBeInViewport();
});

test("a large merge says on its page what it was, commit by commit", async ({ page }) => {
  const inner = commits(9);
  const whole = merge("d", "feat(shop): refund an order", inner);
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: [whole], merged: { [whole.hash]: inner }, opened: [commitLike(whole.hash, whole)] });
  await page.getByTestId("git-commit-row").locator("[data-row-index]").click();
  const brought = page.getByTestId("git-brought-commits");
  await expect(brought.getByRole("listitem"), "folded, so the lines start in sight").toHaveCount(0);
  await brought.getByRole("button", { expanded: false }).click();
  await expect(brought.getByRole("listitem")).toHaveCount(9);
  await brought.getByRole("listitem").nth(6).getByRole("button").click();
  await expect(page.getByTestId("git-commit-heading")).toContainText("change 3");
});

test("the files of a large commit stand in their folders beside the lines, and each is a press or a name away", async ({ page }) => {
  await page.setViewportSize({ width: 2400, height: 900 });
  const past = commits(1);
  const paths = Array.from({ length: 60 }, (_, i) => ({ path: `src/part-${Math.floor(i / 10)}/file-${String(i).padStart(2, "0")}.ts`, oldPath: null, change: "modified" as const, added: 2, removed: 1, secret: false }));
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: past, opened: [commitLike(past[0]!.hash, { ...past[0]!, paths })] });
  await page.getByTestId("git-commit-row").locator("[data-row-index]").click();
  const files = page.getByTestId("git-commit-files");
  await expect(files).toContainText("60 files");
  await expect(files).toContainText("+120");
  const name = files.getByTestId("git-commit-file");
  await expect(name, "only the folders over the file being read are open").toHaveCount(10);
  await expect(files.locator("[aria-current]")).toHaveAttribute("title", "src/part-0/file-00.ts");

  const bar = (path: string) => paneFile(page, path);
  // The way to its neighbours comes once a file's heading is at the top.
  await name.first().click();
  await bar("src/part-0/file-00.ts").getByRole("button", { name: "Next file" }).click();
  await expect(files.locator("[aria-current]")).toHaveAttribute("title", "src/part-0/file-01.ts");
  await expect(bar("src/part-0/file-01.ts").getByRole("button", { name: "Next file" })).toBeFocused();
  await expect(bar("src/part-0/file-01.ts")).toContainText("2 / 60");

  // By its name, wherever its folder is; its folder then stays open.
  await files.getByRole("searchbox", { name: "Find by file name" }).fill("file-47");
  await expect(name).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(bar("src/part-4/file-47.ts").locator("[data-file-heading]")).toBeFocused();
  await files.getByRole("searchbox").fill("");
  await expect(files.locator("[aria-current]")).toHaveAttribute("title", "src/part-4/file-47.ts");
  await expect(files.locator("[aria-current]")).toBeInViewport();

  // Too narrow for both: one line over the lines, which opens and closes again with the choice.
  await page.setViewportSize({ width: 1040, height: 720 });
  await expect(name).toHaveCount(0);
  await page.getByTestId("git-lines").evaluate((el) => el.scrollTo(0, 0));
  await files.getByRole("button", { name: "60 files" }).click();
  await files.getByTestId("git-commit-file").first().click();
  await expect(name).toHaveCount(0);
});

/** The pane's file `path`, and how far its heading stands from the pane's top. */
const paneFile = (page: Page, path: string) => page.locator(`[data-pane-file="${path}"]`);
async function fromTop(page: Page, path: string): Promise<number> {
  const heading = (await paneFile(page, path).locator("[data-file-heading]").boundingBox())!;
  const pane = (await page.getByTestId("git-lines").boundingBox())!;
  return heading.y - pane.y;
}
const rowInView = (page: Page) => page.locator('[data-testid="git-file-row"] [aria-current="true"]');
const askedFor = async (page: Page) =>
  (await repositoryCalls(page, "git_file_lines")).map((call) => (call.files as { path: string }[]).map((file) => file.path));

test("lines are asked for only near the screen, and the list follows the reading", async ({ page }) => {
  const rows = manyRows(5_000);
  await openRepository(page, { changes: [changesWith(rows)] });
  await expect(paneFile(page, rows[0]!.path).locator("[data-line]").first()).toBeVisible();
  const first = await askedFor(page);
  expect(first.flat().length).toBeLessThanOrEqual(20);
  expect(first.every((paths) => paths.length <= 20)).toBe(true);

  // A press brings the file to the top, however far it is, and asks for what is there and not for all between.
  await page.getByTestId("git-column").evaluate((el) => el.scrollTo(0, 70_000));
  await expect(fileRow(page, rows[0]!.path)).toHaveCount(0);
  const far = (await page.getByTestId("git-file-row").nth(20).getAttribute("data-path"))!;
  await fileRow(page, far).getByRole("button").click();
  await expect(paneFile(page, far).locator("[data-line]").first()).toBeVisible();
  expect(await fromTop(page, far)).toBeLessThan(56);
  await expect(rowInView(page)).toHaveAccessibleName(new RegExp(far.split("/").at(-1)!));
  const asked = await askedFor(page);
  expect(asked.every((paths) => paths.length <= 20)).toBe(true);
  expect(asked.flat().length).toBeLessThan(80);

  // Reading on moves the mark, and brings its row back into sight.
  await page.getByTestId("git-column").evaluate((el) => el.scrollTo(0, 0));
  await page.getByTestId("git-lines").hover();
  await page.mouse.wheel(0, 3_000);
  await expect(rowInView(page)).not.toHaveAccessibleName(new RegExp(far.split("/").at(-1)!));
  await expect(rowInView(page)).toBeInViewport();
});

test("a file with a secret name is never asked for, and says why there is no text", async ({ page }) => {
  await openRepository(page, { changes: [recordedChanges("every kind")] });
  await fileRow(page, ".env").getByRole("button").click();
  await expect(paneFile(page, ".env")).toContainText("May hold secrets");
  await expect(paneFile(page, ".env").locator("[data-line]")).toHaveCount(0);
  expect((await askedFor(page)).flat()).not.toContain(".env");
});

test("both ticks of a changed text file say that the whole file goes in, and no other tick does", async ({ page }) => {
  const edited = rowLike("src/app.ts", "src/edited.ts");
  const added = rowLike("src/new.ts", "src/added.ts");
  const picture = recordedChanges("every kind").rows.find((row) => row.kind === "binary" && row.change === "modified" && row.noTick === null)!;
  await openRepository(page, { changes: [changesWith([edited, added, picture])] });
  const tickIn = (path: string) => paneFile(page, path).getByRole("checkbox", { name: `Include ${path} in the commit` });
  for (const tick of [tickIn(edited.path), tickOf(page, edited.path)]) {
    await expect(tick).toHaveAttribute("title", "The whole file goes in. To commit only some lines, ask your agent or run git commit -p in a terminal.");
  }
  for (const { path } of [added, picture]) {
    await fileRow(page, path).getByRole("button").click();
    await expect(tickIn(path)).not.toHaveAttribute("title");
    await expect(tickOf(page, path)).not.toHaveAttribute("title");
  }
});

test("a file pressed near the end comes to the top, and the wheel alone gives the mark to no other", async ({ page }) => {
  const rows = manyRows(12);
  await openRepository(page, { changes: [changesWith(rows)] });
  const headingAtTop = () =>
    page.evaluate(() => {
      const pane = document.querySelector('[data-testid="git-lines"]')!.getBoundingClientRect();
      return document.elementFromPoint(pane.left + 80, pane.top + 28)?.closest<HTMLElement>("[data-pane-file]")?.dataset.paneFile;
    });
  for (const row of [rows.at(-1)!, rows.at(-2)!]) {
    await fileRow(page, row.path).getByRole("button").click();
    await expect(paneFile(page, row.path).locator("[data-line]").first()).toBeVisible();
    await expect.poll(headingAtTop).toBe(row.path);
    await page.getByTestId("git-lines").hover();
    await page.mouse.wheel(0, 100);
    await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
    expect(await headingAtTop()).toBe(row.path);
    await expect(rowInView(page)).toHaveAccessibleName(new RegExp(row.path.split("/").at(-1)!));
  }
});

test("a found word stays in sight where the subject is too long for its row", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  const long = { ...commits(1)[0]!, hash: "b".repeat(40), subject: "fix(shop): keep every ordinary order whole while the last items are counted by the warehouse" };
  await openRepository(page, { changes: [recordedChanges("nothing changed")], commits: [long, ...commits(3)] });
  await page.getByTestId("git-commit-search-open").click();
  await page.getByTestId("git-commit-search").fill("warehouse");
  const row = page.getByTestId("git-commit-row").filter({ hasText: "warehouse" });
  const mark = row.locator("mark");
  await expect(mark).toHaveText("warehouse");
  const [word, box] = [(await mark.boundingBox())!, (await row.locator("[data-sentence]").boundingBox())!];
  expect(word.x + word.width).toBeLessThanOrEqual(box.x + box.width);
  // A reader still hears the whole subject.
  await expect(row.locator("[data-row-index]")).toHaveAccessibleName(/keep every ordinary order whole .* by the warehouse/);
});

test("a long file waits folded, and says how much is not shown once it is opened", async ({ page }) => {
  const long = rowLike("src/long.ts", "src/long.ts", { added: 12_480, removed: 9_311 });
  const cut = linesLike("src/cut.txt", "src/long.ts", { changed: 21_791, shown: 3_000 });
  await openRepository(page, { changes: [changesWith([long, rowLike("src/app.ts", "src/after.ts")])], lines: [linesLike("src/long.ts", "src/long.ts"), cut] });
  await expect(commit(page)).toHaveText("Commit 2 files");
  await paneFile(page, "src/long.ts").getByRole("button", { name: "Show the first 3,000 of 21,791 changed lines" }).click();
  await expect(paneFile(page, "src/long.ts").locator("[data-line]").first()).toBeVisible();
  // The press leaves the reader where they were, at the file's first line.
  expect(await fromTop(page, "src/long.ts")).toBeLessThan(56);
  await expect(paneFile(page, "src/long.ts")).toContainText("Only the first 3,000 of 21,791 changed lines are shown.");
  await paneFile(page, "src/long.ts").getByRole("button", { name: "Open the file in your editor" }).click();
  await expect.poll(() => repositoryCalls(page, "git_open_in_editor")).toHaveLength(1);
});

test("lines somebody has read stay until they ask for the new ones", async ({ page }) => {
  const rows = [rowLike("src/app.ts", "src/a.ts"), rowLike("src/app.ts", "src/b.ts")];
  await openRepository(page, { changes: [changesWith(rows)] });
  await expect(paneFile(page, "src/a.ts").locator("[data-line]").first()).toBeVisible();
  await nowAnswers(page, changesWith([{ ...rows[0]!, stamp: "later" }, rows[1]!]));
  await comeToFront(page);
  await expect(paneFile(page, "src/a.ts")).toContainText("This file changed after it was shown.");
  await expect(fileRow(page, "src/a.ts")).toContainText("Changed since shown");
  await expect(paneFile(page, "src/b.ts")).not.toContainText("changed after it was shown");

  await paneFile(page, "src/a.ts").getByRole("button", { name: "Read again" }).click();
  await expect(paneFile(page, "src/a.ts")).not.toContainText("changed after it was shown");
  await expect(paneFile(page, "src/a.ts").locator("[data-line]").first()).toBeVisible();
});

test("from the list to the lines and back by keyboard, and to a past commit", async ({ page }) => {
  const rows = manyRows(60);
  await openRepository(page, { changes: [changesWith(rows)], commits: commits(30), ownName: "Me" });
  await fileRow(page, rows[0]!.path).getByRole("button").focus();
  await page.keyboard.press("ArrowDown");
  await page.keyboard.press("ArrowDown");
  await expect.poll(() => fromTop(page, rows[2]!.path)).toBeLessThan(56);
  await page.keyboard.press("Enter");
  await expect(paneFile(page, rows[2]!.path).locator("[data-file-heading]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(fileRow(page, rows[2]!.path).getByRole("button")).toBeFocused();

  await goToPlace(page, "history");
  await page.getByTestId("git-commit-row").nth(3).locator("[data-row-index]").click();
  await expect(page.getByTestId("git-commit-heading")).toContainText("change 27");
  await expect(rowInView(page)).toHaveCount(0);
  await page.getByTestId("git-commit-files").getByRole("button", { name: /files/ }).click();
  await page.getByTestId("git-commit-files").getByRole("button", { name: /shop\.txt/ }).click();
  await expect(paneFile(page, "src/shop.txt").locator("[data-file-heading]")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(page.getByTestId("git-commit-row").nth(3).locator("[data-row-index]")).toBeFocused();
  await goToPlace(page, "changes");
  await expect(paneFile(page, rows[2]!.path)).toBeVisible();
});

test("reading upward after a jump, the lines under the eye move only by what was scrolled", async ({ page }) => {
  const rows = manyRows(20);
  const plain = linesLike("src/app.ts", "any");
  const content = plain.content as Extract<typeof plain.content, { form: "lines" }>;
  // Far more lines than the list's counts let the pane guess, so every file above corrects its height.
  const long = { form: "lines" as const, lines: Array.from({ length: 15 }, () => content.lines).flat() };
  await openRepository(page, { changes: [changesWith(rows)], lines: rows.map((row) => linesLike("src/app.ts", row.path, { content: long })) });
  await fileRow(page, rows[12]!.path).getByRole("button").click();
  await expect(paneFile(page, rows[12]!.path).locator("[data-line]").first()).toBeVisible();
  await page.getByTestId("git-lines").hover();
  await page.evaluate(() => {
    const read = { line: null as Element | null, top: 0, moves: [] as number[] };
    const pane = document.querySelector('[data-testid="git-lines"]')!.getBoundingClientRect();
    const paint = new MessageChannel();
    // After each paint: where the line held since the last one stands now.
    paint.port1.onmessage = () => {
      if (read.line?.isConnected) read.moves.push(Math.round(read.line.getBoundingClientRect().top - read.top));
      read.line = document.elementFromPoint(pane.left + pane.width / 2, pane.top + pane.height / 2)?.closest("[data-line]") ?? null;
      read.top = read.line?.getBoundingClientRect().top ?? 0;
    };
    const frame = () => {
      paint.port2.postMessage(null);
      requestAnimationFrame(frame);
    };
    requestAnimationFrame(frame);
    (window as unknown as { __moves: number[] }).__moves = read.moves;
  });
  for (let at = 0; at < 60; at += 1) {
    await page.mouse.wheel(0, -100);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  const moves = await page.evaluate(() => (window as unknown as { __moves: number[] }).__moves);
  expect(moves.filter((by) => by > 0).length).toBeGreaterThan(20);
  // Two wheel steps may fall into one frame; a wrong correction is hundreds.
  expect(Math.max(...moves.map(Math.abs))).toBeLessThanOrEqual(300);
});

test("an opened commit that a terminal took off the branch closes", async ({ page }) => {
  const past = commits(3);
  const at = (head: string) => ({ ...recordedChanges("nothing changed"), head });
  await openRepository(page, { changes: [at(past[0]!.hash)], commits: past });
  const row = (subject: string) => page.getByTestId("git-commit-row").filter({ hasText: subject });
  const heading = page.getByTestId("git-commit-heading");
  await row("change 3").locator("[data-row-index]").click();
  await expect(heading).toContainText("change 3");

  const amended = { ...past[0]!, hash: "b".repeat(40), subject: "other" };
  await nowStandsOn(page, at(amended.hash), [amended, ...past.slice(1)]);
  await comeToFront(page);
  await expect(row("other")).toBeVisible();
  await expect(heading).toHaveCount(0);
  await expect(page.getByTestId("git-commit-row").locator("[aria-current]")).toHaveCount(0);
});

test("an opened commit stays open while a bisect stands on an older one", async ({ page }) => {
  const past = commits(3);
  const at = (head: string, branch: string | null) => ({ ...recordedChanges("nothing changed"), head, branch });
  await openRepository(page, { changes: [at(past[0]!.hash, "main")], commits: past });
  const heading = page.getByTestId("git-commit-heading");
  await page.getByTestId("git-commit-row").filter({ hasText: "change 3" }).locator("[data-row-index]").click();
  await expect(heading).toContainText("change 3");

  await nowStandsOn(page, at(past[1]!.hash, null), past.slice(1));
  await comeToFront(page);
  await expect(page.getByTestId("git-commit-row")).toHaveCount(2);
  await expect(heading).toContainText("change 3");
});

test("two documents among many new files are found, chosen alone and committed in a few presses", async ({ page }) => {
  const note = (path: string, title: string | null, more = {}) => rowLike("map/orders.md", path, { document: { title, kind: "capability" }, ...more });
  const asNew = { change: "added" as const };
  // As Rust lists them: the documents first, then the rest by folder; an agent's new files stand over what was edited.
  const rows = [
    ...Array.from({ length: 20 }, (_, i) => note(`capabilities/draft-${i}.md`, `Draft ${i}`, asNew)),
    note("domains/orders.md", null),
    note("domains/refund-record.md", "환불 기록"),
    ...Array.from({ length: 30 }, (_, i) => rowLike("src/app.ts", `src/made-${i}.ts`, asNew)),
  ];
  await openRepository(page, { changes: [changesWith(rows)] });
  const paths = () => page.getByTestId("git-file-row").evaluateAll((all) => all.map((row) => (row as HTMLElement).dataset.path));
  expect((await paths()).slice(0, 2)).toEqual(["domains/orders.md", "domains/refund-record.md"]);
  await expect(fileRow(page, "domains/refund-record.md").getByTestId("git-document-name")).toHaveText("환불 기록");
  await expect(fileRow(page, "domains/refund-record.md").getByTestId("git-file-name")).toHaveText("refund-record.md");
  await expect(fileRow(page, "domains/orders.md").getByTestId("git-document-name"), "as the map calls it, without a title from Git").toHaveText("주문");
  await expect(commit(page), "nothing is chosen by itself that was not before").toHaveText("Commit 52 files");

  const search = page.getByRole("searchbox", { name: "File or document name" });
  const heights = await Promise.all([search, page.getByTestId("git-documents-only")].map(async (each) => (await each.boundingBox())?.height));
  expect(heights, "one height along the line").toEqual([32, 32]);
  await page.getByTestId("git-documents-only").click();
  await expect(page.getByTestId("git-tick-only")).toHaveText("Select only these 22");
  await search.fill("환불");
  await expect(page.getByTestId("git-file-row")).toHaveCount(1);
  await expect(commit(page), "narrowing changes no choice").toHaveText("Commit 52 files");
  await search.fill("domains/");
  await expect(page.getByTestId("git-file-row")).toHaveCount(2);
  await page.getByTestId("git-tick-only").click();
  await expect(commit(page)).toHaveText("Commit 2 files");
  await expect(page.getByTestId("git-tick-only")).toHaveCount(0);

  // Another screen and back: still the two files, and the choice.
  await page.getByTestId("app-nav-rail-item-map").click();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(search).toHaveValue("domains/");
  await expect(commit(page)).toHaveText("Commit 2 files");

  await search.fill("nowhere");
  await expect(page.getByText("No file matches")).toBeVisible();
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(search).toHaveValue("");
  await expect(tickOf(page, "domains/orders.md")).toBeChecked();
  await expect(tickOf(page, "capabilities/draft-0.md")).not.toBeChecked();
});

/** The line at the middle of the right column, and where it stands. */
const lineRead = (page: Page) =>
  page.getByTestId("git-lines").evaluate((pane) => {
    const box = pane.getBoundingClientRect();
    const line = document.elementFromPoint(box.left + box.width / 2, box.top + box.height / 2)?.closest("[data-line]");
    return line ? { file: line.closest<HTMLElement>("[data-pane-file]")?.dataset.paneFile, line: line.textContent, top: Math.round(line.getBoundingClientRect().top) } : null;
  });

test("leaving Git and coming back finds the line being read, and a file pressed after that begins at its top", async ({ page }) => {
  const rows = manyRows(20);
  const plain = linesLike("src/app.ts", "any");
  const content = plain.content as Extract<typeof plain.content, { form: "lines" }>;
  // Numbered, so that one line is told from the next; far more of them than the list's counts let the pane guess.
  const long = { form: "lines" as const, lines: Array.from({ length: 200 }, (_, i) => ({ ...content.lines[0]!, old: i + 1, new: i + 1, pieces: [{ text: `line ${i}`, marked: false }] })) };
  await openRepository(page, { changes: [changesWith(rows)], lines: rows.map((row) => linesLike("src/app.ts", row.path, { content: long })) });
  await fileRow(page, rows[6]!.path).getByRole("button").click();
  await expect(paneFile(page, rows[6]!.path).locator("[data-line]").first()).toBeVisible();
  await page.getByTestId("git-lines").hover();
  await page.mouse.wheel(0, 1_700);
  // Its heading stays at the pane's top, so the file's own edge tells that the scroll arrived.
  await expect.poll(async () => (await paneFile(page, rows[6]!.path).boundingBox())!.y).toBeLessThan(-1_000);
  let read = await lineRead(page);
  await expect.poll(async () => {
    const before = read;
    read = await lineRead(page);
    return JSON.stringify(read) === JSON.stringify(before);
  }, { message: "the wheel's scroll has ended" }).toBe(true);
  expect(read?.file, "a line of the opened file is read").toBe(rows[6]!.path);

  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("git-page")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(paneFile(page, rows[6]!.path).locator("[data-line]").first()).toBeAttached();
  await expect.poll(() => lineRead(page)).toEqual(read);

  await fileRow(page, rows[7]!.path).getByRole("button").click();
  await expect.poll(() => fromTop(page, rows[7]!.path)).toBeLessThan(56);
});

test("a past commit left open is found where it was read, and opened again begins at its top", async ({ page }) => {
  await page.setViewportSize({ width: 1280, height: 640 });
  await openRepository(page, { changes: [changesWith([])], commits: commits(3) });
  const scrolled = () => page.getByTestId("git-lines").evaluate((pane) => Math.round(pane.scrollTop));
  await page.getByTestId("git-commit-row").nth(1).locator("[data-row-index]").click();
  await expect(page.locator("[data-pane-file] [data-line]").first()).toBeAttached();
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("git-page")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.locator("[data-pane-file] [data-line]").first()).toBeAttached();
  await page.getByTestId("git-lines").hover();
  expect(await scrolled(), "left unread, the commit's own words still stand first").toBe(0);
  await page.mouse.wheel(0, 260);
  await expect.poll(scrolled).toBe(260);

  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("git-page")).toHaveCount(0);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect.poll(scrolled).toBe(260);

  await page.getByTestId("git-commit-row").nth(0).locator("[data-row-index]").click();
  await page.getByTestId("git-commit-row").nth(1).locator("[data-row-index]").click();
  await expect(page.locator("[data-pane-file] [data-line]").first()).toBeAttached();
  await expect.poll(scrolled).toBe(0);
});

test("with nothing to commit Changes shows the last commit, and its row opens it in History", async ({ page }) => {
  const past = commits(3);
  const head = past[0]!.hash;
  await openRepository(page, { changes: [{ ...recordedChanges("nothing changed"), head }], commits: past, opened: [commitLike(head, past[0]!)] });
  await goToPlace(page, "changes");
  const last = page.getByTestId("git-last-commit");
  await expect(page.getByText("Nothing to commit")).toBeVisible();
  await expect(page.getByTestId("git-commit-heading")).toBeVisible();
  await last.getByRole("button").click();
  await expect(page.locator(`[data-testid="git-commit-row"][data-commit="${head}"] [aria-current="true"]`)).toBeVisible();
  await expect(last).toHaveCount(0);
});
