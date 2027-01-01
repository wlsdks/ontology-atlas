import { expect, test, type Page } from "@playwright/test";

import { mountDesktopVault } from "../desktop-rail-arrival-harness";
import { answerCommits, commitAnswer, identityWhere, recordedNameElsewhere, statusNow, type CommitAnswers } from "./commit-answers";
import { gitActs, goToPlace, installGitBridge, type GitAnswers } from "./git-bridge";
import { answerRepository, changesWith, comeBackFromTerminal, comeToFront, linesLike, nowAnswers, recordedChanges, repositoryCalls, rowLike } from "./repository-answers";

/** The form of the next commit: what goes in, what the press comes to, and whose name it carries. */

const PATHS = ["src/a.ts", "src/b.ts", "src/c.ts"];
const rows = PATHS.map((path) => rowLike("src/app.ts", path, { added: 1, removed: 1 }));
const before = changesWith(rows, { branch: "main" });
const HASH = "5f0c1d27".padEnd(40, "0");
const OPENED = [{ path: "src/hook.ts", oldPath: null }];

async function openForm(page: Page, commits: CommitAnswers, { changes = before, git = {}, readMs }: { changes?: typeof before; git?: GitAnswers; readMs?: number } = {}): Promise<void> {
  await installGitBridge(page, { status: { ahead: 0 }, ...git });
  await answerRepository(page, { changes: [changes], readMs, lines: PATHS.map((path) => linesLike("src/app.ts", path)) });
  await answerCommits(page, commits);
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("git-commit-place")).toBeVisible();
  await page.waitForFunction(() => !document.documentElement.classList.contains("route-crossfade"));
}

const title = (page: Page) => page.getByTestId("git-commit-title");
const commit = (page: Page) => page.getByTestId("git-commit");
/** A waiting press still answers a person; Playwright holds back from it unless told. */
const pressWaiting = (page: Page) => commit(page).click({ force: true });
const alsoPush = (page: Page) => page.getByRole("checkbox", { name: "Commit and push" });
const tickOf = (page: Page, path: string) => page.locator(`[data-testid="git-file-row"][data-path="${path}"]`).getByRole("checkbox");
const sent = (page: Page) => repositoryCalls(page, "git_commit_chosen");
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

test("without a subject nothing is sent, and the cursor goes to where one is written", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed") }] });
  await tickOf(page, "src/b.ts").click();
  await alsoPush(page).check();
  await page.getByTestId("git-add-description").filter({ visible: true }).click();
  await expect(page.getByTestId("git-commit-description")).toBeFocused();
  await page.getByTestId("git-commit-description").fill("Why");

  const asksFor = page.getByRole("alert").filter({ hasText: "Enter a commit subject" });
  for (const blank of ["", "   ", "\u3000\t"]) {
    await title(page).fill(blank);
    await commit(page).click();
    await expect(asksFor).toBeVisible();
    await expect(title(page)).toBeFocused();
    await expect(title(page)).toHaveAttribute("aria-invalid", "true");
  }
  await title(page).press("Enter");
  await expect(asksFor).toBeVisible();
  expect(await sent(page)).toEqual([]);
  await expect(commit(page)).toHaveText("Commit 2 files");
  await expect(alsoPush(page)).toBeChecked();
  await expect(page.getByTestId("git-commit-description")).toHaveValue("Why");

  await title(page).press("End");
  await title(page).pressSequentially("f");
  await expect(title(page)).not.toHaveAttribute("aria-invalid", "true");
});

test("commits the ticked files as they were shown, and begins the next one", async ({ page }) => {
  const after = changesWith([rows[1]!], { branch: "main", head: HASH });
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 2 }), then: after }] });
  await tickOf(page, "src/b.ts").click();
  await title(page).fill("  fix(shop): count refunds ");
  await title(page).press("Enter");

  const said = page.getByTestId("git-commit-made");
  await expect(said).toContainText("Committed 2 files.");
  expect(await sent(page)).toEqual([
    {
      vaultPath: expect.any(String),
      subject: "fix(shop): count refunds",
      description: null,
      branch: "main",
      files: ["src/a.ts", "src/c.ts"].map((path) => ({ path, oldPath: null, stamp: `stamp of ${path}` })),
    },
  ]);
  await expect(title(page)).toHaveValue("");
  await expect(title(page)).toBeFocused();
  await expect(page.getByTestId("git-file-row")).toHaveCount(1);
  await expect(tickOf(page, "src/b.ts")).not.toBeChecked();
  await expect(commit(page)).toHaveText("Commit");
  await expect(commit(page)).toHaveAttribute("aria-disabled", "true");
  // It waits for a tick, so that is where its press leads.
  await pressWaiting(page);
  await expect(page.getByTestId("git-tick-all")).toBeFocused();

  await said.getByRole("button", { name: "View commit" }).click();
  await expect(page.getByTestId("git-commit-heading")).toContainText("count refunds");
  await goToPlace(page, "changes");
  await expect(said, "the answer waits there").toContainText("Committed 2 files.");
  await title(page).fill("n");
  await expect(said).toHaveCount(0);
  expect(await gitActs(page)).toEqual([]);
});

for (const [left, over] of [["others are left", [rows[1]!]], ["nothing is left", []]] as const) {
  test(`a file edited again after its commit stands with its new lines, when ${left}`, async ({ page }) => {
    const committed = PATHS.filter((path) => !over.some((row) => row.path === path));
    const after = changesWith([...over], { branch: "main", head: HASH });
    await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: committed.length }), then: after }] });
    const pane = page.locator('[data-pane-file="src/a.ts"]');
    const lines = pane.getByTestId("changed-lines");
    await expect(lines).toBeVisible();
    for (const row of over) await tickOf(page, row.path).click();
    await title(page).fill("fix(shop): count refunds");
    await commit(page).click();
    await expect(page.getByTestId("git-commit-made")).toBeVisible();
    await expect(pane).toHaveCount(0);

    await nowAnswers(page, { ...after, ...changesWith([{ ...rows[0]!, stamp: "edited again" }, ...over], { branch: "main", head: HASH }) });
    await comeBackFromTerminal(page);
    await expect(lines).toBeVisible();
    await expect(pane).not.toContainText("Could not read");
    await title(page).fill("fix(shop): round them too");
    await commit(page).click();
    await expect.poll(async () => (await sent(page)).at(-1)?.files).toEqual([{ path: "src/a.ts", oldPath: null, stamp: "edited again" }]);
  });
}

test("whose name the next commit carries stays in view under a result, a refusal and a changed file", async ({ page }) => {
  const identity = identityWhere({ email: "kim@work.example" });
  const after = changesWith([rows[1]!], { branch: "main", head: HASH });
  const answers = [{ answer: commitAnswer("committed", { hash: HASH, files: 3, alsoHeld: OPENED }), then: after }, { answer: commitAnswer("refused by a hook") }];
  await openForm(page, { commits: answers, identity });
  const name = page.getByTestId("git-commit-name");
  await expect(name).toContainText(identity.email!);
  await tickOf(page, "src/b.ts").click();
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  await expect(page.getByTestId("git-commit-made")).toContainText("hook.ts");
  // Nothing is chosen, so there is nothing for it to stand on.
  await expect(name).toHaveCount(0);
  await tickOf(page, "src/b.ts").click();
  await expect(page.getByTestId("git-commit-made")).toBeVisible();
  await expect(name).toContainText(identity.email!);

  await title(page).fill("fix(shop): round them too");
  await commit(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "Could not commit" })).toBeVisible();
  await expect(name).toContainText(identity.email!);
  await nowAnswers(page, changesWith([{ ...rows[1]!, stamp: "edited again" }], { branch: "main", head: HASH }));
  await comeBackFromTerminal(page);
  const changed = page.getByTestId("git-commit-place").getByRole("button", { name: "Read again" });
  await expect(changed).toBeVisible();
  await expect(name).toContainText(identity.email!);
});

for (const [when, isReadAtItsLines, says] of [
  ["another file changes too", false, "Changed after it was shown: a.ts and 1 more"],
  ["the named file was read at its lines and another one changes", true, "Changed after it was shown: b.ts"],
] as const) {
  test(`Read again beside a refusal renews only what the form names, when ${when}`, async ({ page }) => {
    const edited = (row: (typeof rows)[number]) => ({ ...row, stamp: `${row.path} edited` });
    const [a, b, c] = [rows[0]!, rows[1]!, rows[2]!];
    await openForm(page, { commits: [{ answer: commitAnswer("changed since it was shown", { paths: [a.path] }), then: changesWith([edited(a), b, c], { branch: "main" }) }] });
    for (const path of PATHS) await expect(page.locator(`[data-pane-file="${path}"]`).getByTestId("changed-lines")).toBeAttached();
    await title(page).fill("fix(shop): count refunds");
    await commit(page).click();
    const place = page.getByTestId("git-commit-place");
    const refusal = place.getByRole("alert").filter({ hasText: "Not committed. Changed after it was shown: a.ts" });
    await expect(refusal.getByRole("button", { name: "Read again" })).toBeVisible();

    if (isReadAtItsLines) {
      await page.locator(`[data-pane-file="${a.path}"]`).getByRole("button", { name: "Read again" }).click();
      await expect(place.getByRole("button", { name: "Read again" })).toHaveCount(0);
    }
    await nowAnswers(page, changesWith([edited(a), edited(b), c], { branch: "main" }));
    await comeBackFromTerminal(page);
    await expect(place).toContainText(says);
    await expect(refusal).toBeVisible();
    await expect(refusal.getByRole("button", { name: "Read again" })).toHaveCount(0);
    await expect(place.getByRole("button", { name: "Read again" })).toHaveCount(1);
  });
}

test("with nothing left the form goes, and what was committed is one press away in the history", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }), then: recordedChanges("nothing changed") }] });
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  await expect(page.getByTestId("git-commit-place")).toHaveCount(0);
  await expect(page.getByTestId("git-commit-made")).toContainText("Committed 3 files.");
  await expect(page.getByTestId("git-commit-row"), "the past is another place").toHaveCount(0);
  const view = page.getByRole("button", { name: "View commit" });
  await expect(view).toBeFocused();

  // How to take it back is said to whoever asks to see it.
  await view.click();
  await expect(page).toHaveURL(new RegExp(`tab=history&commit=${HASH}`));
  const heading = page.getByTestId("git-commit-heading");
  await expect(heading).toContainText("count refunds");
  await expect(heading).toContainText("To take this commit back and keep its changes, ask your agent or run git reset --soft HEAD~1 in a terminal. Only before it is pushed.");
  await page.getByTestId("git-commit-row").nth(1).locator("[data-row-index]").click();
  await expect(heading).not.toContainText("count refunds");
  await expect(heading).not.toContainText("git reset");

  // Back over the commits read there, and then to the answer.
  await page.goBack();
  await expect(heading).toContainText("count refunds");
  await page.goBack();
  await expect(page.getByTestId("git-commit-made")).toContainText("Committed 3 files.");
});

const fileRows = (page: Page) => page.getByTestId("git-file-row");

test("the committed files leave the list from under the pointer, before the page says so", async ({ page }) => {
  await openForm(
    page,
    { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 2 }), then: changesWith([rows[2]!], { branch: "main", head: HASH }) }] },
    { readMs: 200 },
  );
  await tickOf(page, "src/c.ts").click();
  await title(page).fill("fix(shop): count refunds");
  await fileRows(page).nth(1).hover();
  await title(page).press("Enter");
  await expect(page.getByTestId("git-commit-made")).toContainText("Committed 2 files.");
  expect(await fileRows(page).count()).toBe(1);
  await expect(tickOf(page, "src/c.ts")).not.toBeChecked();
});

for (const [kind, ms, frames] of [
  ["a plain commit, which shows no words of its own", 100, ["3 files, taken", "1 files, taken, made"]],
  ["a commit that takes longer", 450, ["3 files, taken", "3 files, taken, running", "1 files, taken, made"]],
] as const) {
  test(`the press looks taken from the first frame, and the files go in the frame that says so: ${kind}`, async ({ page }) => {
    const after = changesWith([rows[1]!], { branch: "main", head: HASH });
    await openForm(page, { commits: [{ ms, answer: commitAnswer("committed", { hash: HASH, files: 2 }), then: after }] });
    await tickOf(page, "src/b.ts").click();
    await title(page).fill("fix(shop): count refunds");
    const seen = await page.evaluate(async () => {
      const has = (id: string) => document.querySelector(`[data-testid="${id}"]`) !== null;
      const press = document.querySelector<HTMLElement>('[data-testid="git-commit"]')!;
      const changes: string[] = [];
      press.click();
      press.click();
      do {
        await new Promise(requestAnimationFrame);
        const isTaken = press.ariaDisabled === "true";
        const now = `${document.querySelectorAll('[data-testid="git-file-row"]').length} files${isTaken ? ", taken" : ""}${has("git-commit-running") ? ", running" : ""}${has("git-commit-made") ? ", made" : ""}`;
        if (changes.at(-1) !== now) changes.push(now);
      } while (!has("git-commit-made") && changes.length < 20);
      return changes;
    });
    expect(seen).toEqual(frames);
    expect(await sent(page)).toHaveLength(1);
  });
}

test("a list that went from under the pointer still shows what changes next", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }), then: recordedChanges("nothing changed") }] });
  await title(page).fill("fix(shop): count refunds");
  await fileRows(page).nth(1).hover();
  await title(page).press("Enter");
  await expect(page.getByTestId("git-commit-place")).toHaveCount(0);
  await nowAnswers(page, changesWith([{ ...rows[0]!, stamp: "edited again" }], { branch: "main", head: HASH }));
  await comeToFront(page);
  await expect(fileRows(page)).toHaveCount(1);
});

test("a refusal says its words beside the press and takes nothing away, also over a visit elsewhere", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("refused, and another Git holds the index") }] });
  await tickOf(page, "src/b.ts").click();
  await title(page).fill("count refunds");
  await page.getByTestId("git-add-description").filter({ visible: true }).click();
  await page.getByTestId("git-commit-description").fill("Why");
  await alsoPush(page).check();
  await commit(page).click();

  const refusal = page.getByRole("alert").filter({ hasText: "Could not commit" });
  await expect(refusal.getByRole("region", { name: "Git's output" })).toHaveText(/1 problem\s+Tests failed\./);
  await expect(refusal).toContainText("may still look staged: new.ts");
  await expect(commit(page)).toBeFocused();
  const stands = async () => {
    await expect(refusal).toBeVisible();
    await expect(title(page)).toHaveValue("count refunds");
    await expect(page.getByTestId("git-commit-description")).toHaveValue("Why");
    await expect(alsoPush(page)).toBeChecked();
    await expect(commit(page)).toHaveText("Commit 2 files");
    await expect(tickOf(page, "src/b.ts")).not.toBeChecked();
  };
  await stands();
  await leaveAndReturn(page);
  await stands();
  await title(page).press("End");
  await title(page).pressSequentially("!");
  await expect(refusal).toBeVisible();
  expect(await gitActs(page)).toEqual([]);
});

test("hooks run on while the person is elsewhere, and Stop ends them", async ({ page }) => {
  await openForm(
    page,
    { commits: [{ untilStopped: commitAnswer("stopped") }] },
    { changes: { ...before, hooks: { commit: true, prePush: false } } },
  );
  await title(page).fill("fix(shop): count refunds");
  const topAt = async (width: number) => {
    await page.setViewportSize({ width, height: 900 });
    return (await commit(page).boundingBox())?.y;
  };
  const tops: [number, number | undefined][] = [];
  for (const width of [1728, 1512, 1040]) {
    await topAt(width);
    // The sidebar folds after the window got narrow.
    await expect(page.locator("#git-side")).toHaveCount(width > 1100 ? 1 : 0);
    tops.push([width, await topAt(width)]);
  }
  await title(page).press("ControlOrMeta+Enter");
  const running = page.getByTestId("git-commit-running").filter({ visible: true });
  await expect(running).toContainText("Running commit hooks · 0:0");
  for (const [width, top] of tops) await expect.poll(() => topAt(width), { message: `the press stays under the pointer while the commit runs, at ${width}` }).toBe(top);
  await pressWaiting(page);
  await leaveAndReturn(page);
  await expect(running).toBeVisible();
  await page.getByTestId("git-commit-stop").click();
  await expect(page.getByRole("alert").filter({ hasText: "Stopped. Nothing was committed." })).toBeVisible();
  await expect(running).toHaveCount(0);
  await expect(title(page)).toHaveValue("fix(shop): count refunds");
  expect(await sent(page)).toHaveLength(1);
});

/** Git's lock has stood for `forSeconds`, and the page has read that twice. What the column says then. */
const saysUnderALock = async (page: Page, changes: typeof before, forSeconds: number): Promise<string> => {
  await nowAnswers(page, { ...changes, lock: { file: "/repo/.git/index.lock", forSeconds } });
  const reads = async () => (await repositoryCalls(page, "git_repository_changes")).length;
  for (let read = 0; read < 2; read += 1) {
    const earlier = await reads();
    await comeToFront(page);
    await expect.poll(reads).toBeGreaterThan(earlier);
  }
  return page.getByTestId("git-column").innerText();
};

test("the lock of Atlas's own commit is not called another program's, and one that outlives it is", async ({ page }) => {
  const withHook = { ...before, hooks: { commit: true, prePush: false } };
  await openForm(page, { commits: [{ untilStopped: commitAnswer("stopped") }] }, { changes: withHook });
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  await expect(page.getByTestId("git-commit-running").filter({ visible: true })).toBeVisible();
  for (const forSeconds of [12, 700]) {
    const said = await saysUnderALock(page, withHook, forSeconds);
    expect(said).toContain("a.ts");
    expect(said).not.toMatch(/Another program|locked|index\.lock/);
  }
  await nowAnswers(page, { ...withHook, lock: { file: "/repo/.git/index.lock", forSeconds: 12 } });
  await page.getByTestId("git-commit-stop").click();
  await expect(page.getByTestId("git-column")).toContainText("Another program is using Git here");
});

test("the lock of a Pull from the bar is not called another program's, also after a visit elsewhere", async ({ page }) => {
  await openForm(
    page,
    { commits: [{ answer: commitAnswer("committed") }] },
    { git: { status: { ahead: 0, behind: 1 }, pull: { answer: { updated: true, message: null, guidance: null }, then: { behind: 0 }, ms: 5_000 } } },
  );
  await page.getByTestId("git-sync").getByRole("button", { name: "Pull" }).click();
  await leaveAndReturn(page);
  expect(await saysUnderALock(page, before, 12)).not.toContain("Another program");
  expect(await gitActs(page)).toEqual(["git_pull"]);
});

test("a commit that ended while the person was elsewhere is told when they return", async ({ page }) => {
  await openForm(page, { commits: [{ ms: 600, answer: commitAnswer("committed", { hash: HASH, files: 3 }), then: changesWith([rowLike("src/app.ts", "src/d.ts")], { branch: "main", head: HASH }) }] });
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  await page.getByTestId("app-nav-rail-item-map").click();
  await expect(page.getByTestId("git-commit-place")).toHaveCount(0);
  // The folder holds the commit once Git has answered.
  await expect
    .poll(() => page.evaluate(() => (window as unknown as { __repository: { changes: { head: string | null }[] } }).__repository.changes[0]!.head))
    .toBe(HASH);
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("git-commit-made")).toContainText("Committed 3 files.");
  await expect(title(page)).toHaveValue("");
  await expect(tickOf(page, "src/d.ts")).toBeChecked();
});

test("a push waits when something else went in, and goes with the press beside the names", async ({ page }) => {
  await openForm(
    page,
    {
      commits: [
        {
          answer: commitAnswer("committed with what a hook changed and added", { hash: HASH, files: 4, alsoHeld: OPENED }),
          then: changesWith([rowLike("src/app.ts", "src/d.ts")], { branch: "main", head: HASH }),
        },
      ],
    },
    { git: { push: { answer: { pushed: true, upstreamSet: true, message: null, guidance: null } } } },
  );
  await title(page).fill("fix(shop): count refunds");
  await alsoPush(page).check();
  await commit(page).click();
  const said = page.getByTestId("git-commit-made");
  await expect(said).toContainText("Committed 4 files.");
  await expect(said).toContainText("1 of them was changed or added while committing: hook.ts");
  await expect(said).toContainText("Not pushed yet.");
  expect(await gitActs(page)).toEqual([]);
  await expect(alsoPush(page)).toBeChecked();
  // The next message does not take the names away: they still have to be looked at.
  await title(page).fill("The next one");
  await leaveAndReturn(page);
  await expect(said).toContainText("Not pushed yet.");

  await said.getByRole("button", { name: "Push" }).click();
  await expect(said).toContainText("Committed 4 files and pushed.");
  expect(await gitActs(page)).toEqual(["git_push_only"]);
  await expect(title(page)).toHaveValue("The next one");
});

const editedMeanwhile = changesWith([{ ...rows[0]!, stamp: "an agent wrote" }], { branch: "main", head: HASH });
const barPush = (page: Page) => page.getByTestId("git-sync").getByRole("button", { name: "Push" });
const pushes = { git: { push: { answer: { pushed: true, upstreamSet: true, message: null, guidance: null } } } };

test("a commit is told though one of its files changed while it was made", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }), ms: 300, then: editedMeanwhile }] });
  await expect(page.locator('[data-pane-file="src/a.ts"] [data-line]').first()).toBeVisible();
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  const place = page.getByTestId("git-commit-place");
  await expect(place).toContainText("Changed after it was shown: a.ts");
  await expect(place).toContainText("Committed 3 files.");
});

test("what else went into a commit is named over a file that changed meanwhile, also after Read again", async ({ page }) => {
  const answer = commitAnswer("committed with what a hook changed and added", { hash: HASH, files: 4, alsoHeld: OPENED });
  await openForm(page, { commits: [{ answer, ms: 300, then: editedMeanwhile }] }, pushes);
  await expect(page.locator('[data-pane-file="src/a.ts"] [data-line]').first()).toBeVisible();
  await title(page).fill("fix(shop): count refunds");
  await alsoPush(page).check();
  await commit(page).click();
  const said = page.getByTestId("git-commit-made");
  const changed = page.getByTestId("git-commit-place").getByText("Changed after it was shown: a.ts");
  await expect(changed).toBeVisible();
  const names = async () => {
    await expect(said).toContainText("Committed 4 files.");
    await expect(said).toContainText("changed or added while committing: hook.ts");
    await expect(said).toContainText("Not pushed yet.");
  };
  await names();
  expect((await said.boundingBox())!.y).toBeLessThan((await changed.boundingBox())!.y);
  await page.getByTestId("git-commit-place").getByRole("button", { name: "Read again" }).click();
  await expect(changed).toHaveCount(0);
  await names();
  expect(await gitActs(page)).toEqual([]);
  // Named, it may go from the bar as well.
  await barPush(page).click();
  await expect.poll(() => gitActs(page)).toEqual(["git_push_only"]);
});

test("the bar pushes no commit whose hooks still run, nor one with files nobody has named", async ({ page }) => {
  const answer = commitAnswer("committed with what a hook changed and added", { hash: HASH, files: 4, alsoHeld: OPENED });
  await openForm(page, { commits: [{ untilStopped: answer, then: changesWith([rows[1]!], { branch: "main", head: HASH }) }] }, pushes);
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  await expect(page.getByTestId("git-commit-running").filter({ visible: true })).toBeVisible();
  // The commit exists, and a post-commit hook runs on.
  await statusNow(page, { ahead: 1, aheadHashes: [HASH], headHash: HASH });
  await comeToFront(page);
  await expect(page.getByTestId("git-push")).toContainText("1");
  await barPush(page).click({ force: true });
  await expect(page.getByTestId("git-answer")).toContainText("Available when the running task ends");
  expect(await gitActs(page)).toEqual([]);

  await goToPlace(page, "ontology");
  await page.evaluate(() => (window as unknown as { __TAURI_INTERNALS__: { invoke(command: string): Promise<unknown> } }).__TAURI_INTERNALS__.invoke("git_commit_stop"));
  await comeToFront(page);
  await expect(page.getByTestId("atlas-git-workbench")).toBeVisible();
  await expect.poll(async () => {
    await barPush(page).click({ force: true });
    return page.getByTestId("git-answer").innerText();
  }).toContain("First check in Changes what else was committed.");
  expect(await gitActs(page)).toEqual([]);

  await goToPlace(page, "changes");
  await expect(page.getByTestId("git-commit-made")).toContainText("changed or added while committing: hook.ts");
  await barPush(page).click();
  await expect.poll(() => gitActs(page)).toEqual(["git_push_only"]);
});

test("a push from the bar ends what the form still waited for", async ({ page }) => {
  await openForm(
    page,
    { commits: [{ answer: commitAnswer("stopped once it was made", { hash: HASH }), then: changesWith([rows[1]!], { branch: "main", head: HASH }) }] },
    { git: { push: { answer: { pushed: true, upstreamSet: true, message: null, guidance: null } } } },
  );
  await title(page).fill("fix(shop): count refunds");
  await alsoPush(page).check();
  await commit(page).click();
  const said = page.getByTestId("git-commit-made");
  await expect(said).toContainText("Stopped, but the commit was already made.");
  await expect(said.getByRole("button", { name: "Push" })).toBeVisible();
  await page.getByTestId("git-sync").getByRole("button", { name: "Push" }).click();
  await expect(said.getByRole("button", { name: "Push" })).toHaveCount(0);
});

test("pushes with the commit when it holds what was shown, and pulls first when the remote refuses", async ({ page }) => {
  await openForm(
    page,
    { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }), then: changesWith([rows[1]!], { branch: "main", head: HASH }) }] },
    {
      git: {
        push: { answer: { pushed: false, upstreamSet: false, message: "push-non-fast-forward", guidance: "git pull" } },
        pull: { answer: { ok: true, upstream: "origin/main", changedFiles: 2 } },
      },
    },
  );
  await title(page).fill("fix(shop): count refunds");
  await alsoPush(page).check();
  await commit(page).click();
  const said = page.getByTestId("git-commit-made");
  await expect(said).toContainText("Committed 3 files.");
  await expect(said).toContainText("Pull first, then push again.");
  await expect(title(page)).toHaveValue("");
  const inBar = (name: string) => page.getByTestId("git-sync").getByRole("button", { name });
  await expect(inBar("Push")).toHaveAttribute("aria-disabled", "true");
  await expect(inBar("Pull")).not.toHaveAttribute("aria-disabled", "true");
  await said.getByRole("button", { name: "Pull" }).click();
  await expect(page.getByTestId("git-answer")).toContainText("Pulled");
  await expect(said).not.toContainText("Pull first");
  await said.getByRole("button", { name: "Push" }).click();
  await expect.poll(() => gitActs(page)).toEqual(["git_push_only", "git_pull", "git_push_only"]);
});

const onRelease = { branch: "release", upstream: "origin/release", headHash: "a".repeat(40), aheadHashes: ["a".repeat(40)], ahead: 1, behind: 0 };
const pushesTo = async (page: Page) => (await repositoryCalls(page, "git_push_only")).map((asked) => [asked.expectedBranch, asked.expectedHead]);

test("a commit whose push was refused still asks for a pull after a fetch brought what it lacks", async ({ page }) => {
  await openForm(
    page,
    { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }), then: changesWith([rows[1]!], { branch: "main", head: HASH }) }] },
    {
      git: {
        push: { answer: { pushed: false, upstreamSet: false, message: "push-non-fast-forward", guidance: "git pull" } },
        fetch: { answer: { ok: true, upstream: "origin/main", ahead: 1, behind: 1, summary: null } },
      },
    },
  );
  await title(page).fill("fix(shop): count refunds");
  await alsoPush(page).check();
  await commit(page).click();
  const said = page.getByTestId("git-commit-made");
  await expect(said.getByRole("button", { name: "Pull" })).toBeVisible();
  await statusNow(page, { behind: 1 });
  await page.getByTestId("git-sync").getByRole("button", { name: "Fetch" }).click();
  await expect(page.getByTestId("git-answer")).toContainText("Fetched");
  await expect(said.getByRole("button", { name: "Pull" })).toBeVisible();
  await expect(said.getByRole("button", { name: "Push" })).toHaveCount(0);
});

test("a push the remote refuses says so in the remote's words, under the commit and in the bar", async ({ page }) => {
  const refused = { pushed: false, upstreamSet: false, message: "push-refused-by-remote: Ask Ann first.", guidance: null };
  await openForm(
    page,
    { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }), then: changesWith([rows[1]!], { branch: "main", head: HASH }) }] },
    { git: { push: { answer: refused } } },
  );
  await title(page).fill("fix(shop): count refunds");
  await alsoPush(page).check();
  await commit(page).click();
  const said = page.getByTestId("git-commit-made");
  await expect(said).toContainText("the remote refused it. Your commits are still on this computer.");
  await expect(said.getByTestId("git-words")).toHaveText("Ask Ann first.");
  await barPush(page).click();
  await expect(page.getByTestId("git-answer")).toContainText("the remote refused it. Your commits are still on this computer. (Ask Ann first.)");
});

test("a commit whose push failed is sent only from its own branch", async ({ page }) => {
  const after = changesWith([rows[2]!], { branch: "main", head: HASH });
  await openForm(
    page,
    { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 2 }), then: after }] },
    { git: { push: { answer: { pushed: false, upstreamSet: false, message: "ssh: connect to host example.com port 22", guidance: null } } } },
  );
  await tickOf(page, "src/c.ts").click();
  await alsoPush(page).check();
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  const said = page.getByTestId("git-commit-made");
  const push = said.getByRole("button", { name: "Push" });
  await expect(push).toBeVisible();
  expect(await pushesTo(page)).toEqual([["main", HASH]]);

  // In a terminal: git switch release
  await nowAnswers(page, { ...after, branch: "release", head: onRelease.headHash });
  await statusNow(page, onRelease);
  await comeToFront(page);
  await expect(page.getByTestId("git-branch")).toContainText("release");
  await expect(push).toHaveCount(0);
  await expect(said).toContainText("Committed 2 files.");
  await expect(said).toContainText("Your commit is still on this computer.");

  // And back, with another commit laid on it.
  const onTop = "b".repeat(40);
  await nowAnswers(page, { ...after, head: onTop });
  await statusNow(page, { branch: "main", upstream: "origin/main", headHash: onTop, aheadHashes: [onTop, HASH], ahead: 2 });
  await comeToFront(page);
  await push.click();
  await expect.poll(() => pushesTo(page)).toEqual([["main", HASH], ["main", onTop]]);

  // git reset HEAD~2
  await nowAnswers(page, before);
  await statusNow(page, { headHash: "f".repeat(40), aheadHashes: [], ahead: 0 });
  await comeToFront(page);
  await expect(page.getByTestId("git-file-row")).toHaveCount(3);
  await expect(push).toHaveCount(0);
});

test("a commit is said to be pushed once its branch has nothing left to push, not once it was taken back", async ({ page }) => {
  const after = changesWith([rows[2]!], { branch: "main", head: HASH });
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 2 }), then: after }] });
  await tickOf(page, "src/c.ts").click();
  await title(page).fill("fix(shop): count refunds");
  await title(page).press("Enter");
  const said = page.getByTestId("git-commit-made");
  await expect(said).toContainText("Committed 2 files.");

  // git reset HEAD~1
  await nowAnswers(page, before);
  await statusNow(page, { headHash: "f".repeat(40), aheadHashes: [], ahead: 0 });
  await comeToFront(page);
  await expect(page.getByTestId("git-file-row")).toHaveCount(3);
  await expect(page.getByTestId("git-push")).not.toContainText("unpushed");
  await expect(said).toContainText("Committed 2 files.");

  // git reset HEAD@{1} and git push
  // A pointer left on the files holds the next read back, as rows never move under it.
  await page.mouse.move(0, 0);
  await nowAnswers(page, after);
  await statusNow(page, { headHash: HASH });
  await comeBackFromTerminal(page);
  await expect(said).toContainText("Committed 2 files and pushed.");
});

test("a branch switched while the hooks run is never pushed for the commit", async ({ page }) => {
  await openForm(
    page,
    { commits: [{ ms: 600, answer: commitAnswer("committed", { hash: HASH, files: 3 }), then: changesWith([rows[2]!], { branch: "release", head: onRelease.headHash }) }] },
    { git: { push: { error: "push-state-changed: " } } },
  );
  await alsoPush(page).check();
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  await expect.poll(() => sent(page)).toHaveLength(1);
  // Git answers a moment later than the commit, so the branch is another by the time the page reads it.
  await page.evaluate((status) => {
    const { __repository: repository } = window as unknown as { __repository: { status: object } };
    let now = repository.status;
    Object.defineProperty(repository, "status", { get: () => ({ ...now, ...status }), set: (next: object) => (now = next) });
  }, onRelease);
  const said = page.getByTestId("git-commit-made");
  await expect(said).toContainText("Your commit is still on this computer.");
  await expect(page.getByTestId("git-branch")).toContainText("release");
  await expect(said.getByRole("button", { name: "Push" })).toHaveCount(0);
  expect(await pushesTo(page)).toEqual([["main", HASH]]);
});

test("a branch that moved is named, and the next press goes to it; on none, Commit waits", async ({ page }) => {
  await openForm(page, {
    commits: [
      { answer: commitAnswer("another branch"), then: { ...before, branch: "side" } },
      { answer: commitAnswer("another branch"), then: { ...before, branch: null, detached: true }, status: { branch: "HEAD", detached: true, upstream: null, ahead: null, behind: null } },
    ],
  });
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  await expect(page.getByRole("alert").filter({ hasText: "switched from main to side" })).toBeVisible();
  await expect(title(page)).toHaveValue("fix(shop): count refunds");
  await commit(page).click();
  await expect(page.getByText("A commit is checked out, not a branch")).toBeVisible();
  expect((await sent(page)).map((asked) => asked.branch)).toEqual(["main", "side"]);
  await expect(commit(page)).toHaveAttribute("aria-disabled", "true");
  await pressWaiting(page);
  await expect(title(page)).toHaveValue("fix(shop): count refunds");
  await expect(commit(page)).toHaveText("Commit 3 files");
  expect(await sent(page)).toHaveLength(2);
});

test("a file read in another state holds the commit until it is read again", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }) }] });
  await title(page).fill("fix(shop): count refunds");
  await expect(page.locator('[data-pane-file="src/a.ts"] [data-line]').first()).toBeVisible();
  const later = structuredClone(before);
  later.rows[0]!.stamp = "a later state";
  await nowAnswers(page, later);
  await comeToFront(page);
  const again = page.getByTestId("git-commit-place").getByRole("button", { name: "Read again" });
  await expect(page.getByTestId("git-commit-place")).toContainText("Changed after it was shown: a.ts");
  await pressWaiting(page);
  await expect(again).toBeFocused();
  expect(await sent(page)).toEqual([]);
  await again.click();
  await expect(again).toHaveCount(0);
  await commit(page).click();
  await expect.poll(async () => (await sent(page)).length).toBe(1);
  const [asked] = (await sent(page)) as { files: { stamp: string }[] }[];
  expect(asked!.files[0]!.stamp).toBe("a later state");
});

test("a file that is away while another Git writes and comes back with other text holds the commit too", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }) }] });
  await tickOf(page, "src/b.ts").click();
  await title(page).fill("fix(shop): count refunds");
  await expect(page.locator('[data-pane-file="src/a.ts"] [data-line]').first()).toBeVisible();
  // git commit src/b.ts, with a hook that sets the other files aside.
  await nowAnswers(page, { ...before, rows: rows.slice(1), total: 2, lock: { file: "/repo/.git/index.lock", forSeconds: 12 } });
  await comeBackFromTerminal(page);
  await expect(page.getByTestId("git-file-row")).toHaveCount(2);
  const later = structuredClone(before);
  later.rows[0]!.stamp = "a later state";
  await nowAnswers(page, later);
  await comeBackFromTerminal(page);
  await expect(tickOf(page, "src/a.ts")).toBeChecked();
  await expect(page.getByTestId("git-commit-place")).toContainText("Changed after it was shown: a.ts");
  await pressWaiting(page);
  expect(await sent(page)).toEqual([]);
});

// `git add src/c.ts; git commit` with a hook that sets the other files aside, but no lock while it runs.
test("a file left out by hand stays out though the list was without it", async ({ page }) => {
  const left = changesWith([rows[1]!], { branch: "main", head: HASH });
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 2 }), then: left }] });
  await tickOf(page, "src/b.ts").click();
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  await expect(tickOf(page, "src/b.ts")).not.toBeChecked();
  await nowAnswers(page, changesWith([rows[2]!], { branch: "main", head: HASH }));
  await comeBackFromTerminal(page);
  await expect(tickOf(page, "src/c.ts")).toBeChecked();
  await nowAnswers(page, changesWith([rows[1]!, rows[2]!], { branch: "main", head: HASH }));
  await comeBackFromTerminal(page);
  await expect(page.getByTestId("git-file-row")).toHaveCount(2);
  await expect(tickOf(page, "src/b.ts")).not.toBeChecked();
});

test("a file left out by hand and away while a commit is made stays out of the next one", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 2 }), then: changesWith([rows[1]!], { branch: "main", head: HASH }) }] });
  await tickOf(page, "src/b.ts").click();
  await title(page).fill("fix(shop): count refunds");
  await nowAnswers(page, { ...before, rows: [rows[0]!, rows[2]!], total: 2, lock: { file: "/repo/.git/index.lock", forSeconds: 12 } });
  await comeBackFromTerminal(page);
  await expect(page.getByTestId("git-file-row")).toHaveCount(2);
  await commit(page).click();
  await expect(page.getByTestId("git-commit-made")).toBeVisible();
  await expect(tickOf(page, "src/b.ts")).not.toBeChecked();
});

test("a file that was read, left the list and is back with other text holds the commit", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }) }] });
  await expect(page.locator('[data-pane-file="src/a.ts"] [data-line]').first()).toBeVisible();
  await nowAnswers(page, { ...before, rows: rows.slice(1), total: 2 });
  await comeBackFromTerminal(page);
  await expect(page.getByTestId("git-file-row")).toHaveCount(2);
  const later = structuredClone(before);
  later.rows[0]!.stamp = "a later state";
  await nowAnswers(page, later);
  await comeBackFromTerminal(page);
  await expect(tickOf(page, "src/a.ts")).toBeChecked();
  await title(page).fill("fix(shop): count refunds");
  await expect(page.getByTestId("git-commit-place")).toContainText("Changed after it was shown: a.ts");
  await pressWaiting(page);
  expect(await sent(page)).toEqual([]);
});

const elsewhere = {
  "another screen": { go: (page: Page) => page.getByTestId("app-nav-rail-item-map").click(), back: (page: Page) => page.getByTestId("app-nav-rail-item-git").click() },
  "the history": { go: (page: Page) => goToPlace(page, "history"), back: (page: Page) => goToPlace(page, "changes") },
};
for (const [name, { go, back }] of Object.entries(elsewhere)) {
  test(`a file read before a visit to ${name} and changed meanwhile holds the commit too`, async ({ page }) => {
    await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }) }] });
    await title(page).fill("fix(shop): count refunds");
    const read = page.locator('[data-pane-file="src/a.ts"]');
    await expect(read.locator("[data-line]").first()).toBeVisible();
    await go(page);
    await expect(page.getByTestId("git-commit-place")).toHaveCount(0);
    const later = structuredClone(before);
    later.rows[0]!.stamp = "an agent wrote";
    await nowAnswers(page, later);
    await back(page);

    const place = page.getByTestId("git-commit-place");
    await expect(place).toContainText("Changed after it was shown: a.ts");
    await expect(page.getByTestId("map-navigation-kept"), "the picture of the screen that left").toHaveCount(0);
    await expect(read).toContainText("This file changed after it was shown.");
    await expect(page.locator('[data-pane-file="src/b.ts"] [data-line]').first()).toBeVisible();
    await title(page).press("Enter");
    await expect(place.getByRole("button", { name: "Read again" })).toBeFocused();
    expect(await sent(page)).toEqual([]);

    await read.getByRole("button", { name: "Read again" }).click();
    await expect(read.locator("[data-line]").first()).toBeVisible();
    await commit(page).click();
    await expect.poll(async () => (await sent(page)).length).toBe(1);
    const [asked] = (await sent(page)) as { files: { stamp: string }[] }[];
    expect(asked!.files.map((file) => file.stamp)).toEqual(["an agent wrote", "stamp of src/b.ts", "stamp of src/c.ts"]);
  });
}

test("with no email Commit waits for one, which only its own press writes and Undo takes back", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed") }], identity: identityWhere({ name: "Kim", email: null }) });
  const place = page.getByTestId("git-commit-place");
  const email = page.getByTestId("git-name-email");
  await title(page).fill("fix(shop): count refunds");
  await expect(place).toContainText("Enter the name and email for your commits");
  await expect(place.getByRole("button", { name: "Cancel" })).toHaveCount(0);
  await pressWaiting(page);
  await expect(email).toBeFocused();
  await email.fill("kim@work.example");
  await leaveAndReturn(page);
  await expect(email).toHaveValue("kim@work.example");
  expect(await repositoryCalls(page, "git_identity_set")).toEqual([]);
  await email.press("Enter");
  await expect(place).toContainText("Set the name and email for this repository.");
  expect(await repositoryCalls(page, "git_identity_set")).toEqual([{ vaultPath: expect.any(String), name: "Kim", email: "kim@work.example" }]);
  await expect(commit(page)).not.toHaveAttribute("aria-disabled", "true");
  await expect(page.getByTestId("git-name-undo")).toBeFocused();
  await page.getByTestId("git-name-undo").click();
  await expect(place).toContainText("Enter the name and email for your commits");
  expect(await sent(page)).toEqual([]);
});

test("the name that may be the wrong one stands before the press, and says where it could not be set", async ({ page }) => {
  await openForm(page, { identity: identityWhere({ email: "kim@work.example" }), setName: { answer: recordedNameElsewhere("outside") } });
  await title(page).fill("fix(shop): count refunds");
  const change = page.getByTestId("git-name-change");
  await expect(page.getByTestId("git-commit-name")).toContainText("As Kim at work · kim@work.example");
  await change.click();
  await expect(page.getByTestId("git-name-name")).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(change).toBeFocused();
  await change.click();
  await page.getByTestId("git-name-email").fill("kim@home.example");
  await page.getByRole("button", { name: "Set for this repository" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Nothing was written." })).toContainText("/planted/kept/config");
  await expect(page.getByTestId("git-name-email")).toHaveValue("kim@home.example");
});

test("a name that cannot be taken back says why where Undo stands, beside the way to enter it", async ({ page }) => {
  await openForm(page, { identity: identityWhere({ email: "kim@work.example" }), undoNameError: "git-identity-undo-gone: " });
  await page.getByTestId("git-name-change").click();
  await page.getByTestId("git-name-email").fill("kim@home.example");
  await page.getByTestId("git-name-set").click();
  const undo = page.getByTestId("git-name-undo");
  await expect(undo).toBeFocused();
  await undo.click();
  await expect(page.getByTestId("git-commit-place").getByRole("alert").filter({ hasText: "Atlas no longer holds the earlier name and email." })).toBeVisible();
  await expect(undo).toBeFocused();
  await expect(page.getByTestId("git-commit-name")).toContainText("As Kim at work · kim@home.example");
  await page.getByTestId("git-name-change").click();
  await expect(page.getByTestId("git-name-email")).toHaveValue("kim@home.example");
});

test("Commit and push says that it skips the pre-push hook, under the name where that stands too", async ({ page }) => {
  await openForm(page, { identity: identityWhere({ email: "kim@work.example" }) }, { changes: { ...before, hooks: { commit: false, prePush: true } } });
  const place = page.getByTestId("git-commit-place");
  await title(page).fill("fix(shop): count refunds");
  await expect(place).toContainText("As Kim at work");
  await expect(place).not.toContainText("pre-push");
  await alsoPush(page).check();
  await expect(place).toContainText(/As Kim at work.*Atlas skips the pre-push hook\./s);
});

test("a commit never carries the old name while another stands typed", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 3 }) }], identity: identityWhere({ email: "kim@work.example" }) });
  await title(page).fill("fix(shop): count refunds");
  await page.getByTestId("git-name-change").click();
  await expect(commit(page)).not.toHaveAttribute("aria-disabled", "true");
  const email = page.getByTestId("git-name-email");
  await email.fill("kim@home.example");
  await expect(commit(page)).toHaveAttribute("aria-disabled", "true");
  const set = page.getByRole("button", { name: "Set for this repository" });
  await pressWaiting(page);
  await expect(set).toBeFocused();
  await title(page).press("ControlOrMeta+Enter");
  await expect(set).toBeFocused();
  expect(await sent(page)).toEqual([]);

  await page.getByTestId("git-name-fields").getByRole("button", { name: "Cancel" }).click();
  await expect(commit(page)).not.toHaveAttribute("aria-disabled", "true");
  await page.getByTestId("git-name-change").click();
  await email.fill("kim@home.example");
  await set.click();
  await expect(commit(page)).not.toHaveAttribute("aria-disabled", "true");
  await commit(page).click();
  await expect.poll(async () => (await sent(page)).length).toBe(1);
});

test("a pull that leaves as many files changed still shows what it brought, and moves nothing", async ({ page }) => {
  const many = Array.from({ length: 60 }, (_, index) => rowLike("src/app.ts", `src/file-${String(index).padStart(2, "0")}.ts`, { added: 1, removed: 1 }));
  await openForm(
    page,
    { commits: [{ answer: commitAnswer("committed") }] },
    { changes: changesWith(many, { branch: "main" }), git: { status: { ahead: 0, behind: 1 }, pull: { answer: { updated: true, message: null, guidance: null }, then: { behind: 0 }, ms: 200 } } },
  );
  await title(page).fill("fix(shop): count refunds");
  await tickOf(page, "src/file-01.ts").click();
  const column = page.getByTestId("git-column");
  await column.evaluate((element) => element.scrollTo(0, 400));
  const firstSeen = () => column.evaluate((element) => {
    const top = element.getBoundingClientRect().top + 120;
    const row = [...element.querySelectorAll<HTMLElement>("[data-path]")].find((each) => each.getBoundingClientRect().top >= top)!;
    return `${row.dataset.path} ${Math.round(row.getBoundingClientRect().top)}`;
  });
  const reading = await firstSeen();
  const historyReads = (await repositoryCalls(page, "git_repository_history")).length;

  const after = many.map((row, index) => (index === 14 ? { ...row, added: 77, stamp: "from the pull" } : row));
  await nowAnswers(page, changesWith(after, { branch: "main" }));
  await page.getByTestId("git-sync").getByRole("button", { name: "Pull" }).click();
  await expect(page.locator('[data-testid="git-file-row"][data-path="src/file-14.ts"]')).toContainText("+77");
  await expect.poll(async () => (await repositoryCalls(page, "git_repository_history")).length).toBeGreaterThan(historyReads);
  expect(await firstSeen()).toBe(reading);
  await expect(title(page)).toHaveValue("fix(shop): count refunds");
  await expect(commit(page)).toHaveText("Commit 59 files");
  await column.evaluate((element) => element.scrollTo(0, 0));
  await expect(tickOf(page, "src/file-01.ts")).not.toBeChecked();
});

test("a name everybody here already knows is not drawn", async ({ page }) => {
  await openForm(page, { identity: identityWhere({ draw: false }) });
  await expect(page.getByTestId("git-commit-name")).toHaveCount(0);
  await expect(page.getByTestId("git-name-fields")).toHaveCount(0);
});

test("Add a description stays inside the form at every width of the window", async ({ page }) => {
  await openForm(page, {});
  const words = page.getByTestId("git-add-description").filter({ visible: true });
  for (const width of [1920, 1728, 1600, 1512, 1366, 1280, 1100, 1040]) {
    await page.setViewportSize({ width, height: 900 });
    await expect(words).toHaveCount(1);
    await expect.poll(async () => {
      const [text, field] = [await words.evaluate((press) => { const range = document.createRange(); range.selectNodeContents(press); return range.getBoundingClientRect().right; }), (await title(page).boundingBox())!];
      return text - (field.x + field.width);
    }, { message: `the words end by the edge of the title's field at ${width}` }).toBeLessThanOrEqual(1);
  }
});

test("what a commit came to is not said over the files of another branch, and is again on its own", async ({ page }) => {
  await openForm(page, { commits: [{ answer: commitAnswer("committed", { hash: HASH, files: 2 }), then: changesWith([rows[2]!], { head: HASH }) }] });
  await title(page).fill("fix(shop): count refunds");
  await commit(page).click();
  const said = page.getByTestId("git-commit-made");
  await expect(said).toContainText("Committed 2 files");
  const own = { branch: "main", headHash: HASH };
  await nowAnswers(page, changesWith([rows[2]!], { branch: "release", head: onRelease.headHash }));
  await statusNow(page, onRelease);
  await comeBackFromTerminal(page);
  await expect(page.getByTestId("git-branch")).toContainText("release");
  await expect(said).toHaveCount(0);
  await nowAnswers(page, changesWith([rows[2]!], { head: HASH }));
  await statusNow(page, own);
  await comeBackFromTerminal(page);
  await expect(said).toContainText("Committed 2 files");
});
