import { expect, test } from "@playwright/test";

import { answerAccounts, commitFormWithAccounts, gitWithAccounts, KEY, openAccounts, SAVED } from "./accounts-fixture";
import { openGit } from "./git-bridge";
import { answerMerge, conflictLines, stoppedAt } from "./merge-answers";
import { answerRepository, changesWith, rowLike } from "./repository-answers";

/** The accounts of this computer, at the end of Git's bar and in Settings. What each press writes is `git-accounts`'s own tests. */

const WORK = { label: "Work", email: "kim@work.example", signsIn: KEY };
const CLIENT = { label: "Client", email: "kim@client.example", signsIn: SAVED };

test("a second account takes one field and one press, and the way back one more", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 950 });
  const rust = await gitWithAccounts(page);
  const panel = await openAccounts(page);
  await panel.getByTestId("git-account-add").click();
  const email = panel.getByTestId("git-account-email");
  await expect(email).toBeFocused();
  await expect(panel.getByTestId("git-account-save-here")).toHaveAttribute("aria-disabled", "true");
  await email.fill("kim@work.example");
  await expect(panel.getByTestId("git-account-filled")).toHaveText("Name Kim, label Work, Default sign-in");
  await expect(panel.getByTestId("git-account-effect")).toContainText("With Work, commits here will carry kim@work.example");
  await expect(panel).not.toContainText("user.email");
  await email.press("Enter");

  await expect(panel.getByTestId("git-account-said")).toContainText("This repository now uses Work.");
  await expect(panel.getByTestId("git-account-said")).toContainText("The gh command has its own active account.");
  await expect(panel.getByTestId("git-account-row")).toBeChecked();
  await expect(page.getByTestId("git-account-press")).toContainText("Work");
  await panel.getByTestId("git-account-undo").click();
  await expect(panel.getByTestId("git-account-said")).toHaveText("Back on this computer's default.");
  await expect(panel.getByTestId("git-account-default")).toBeChecked();

  // Again, and after leaving: one press, and it is still chosen.
  await panel.getByTestId("git-account-row").click();
  await expect(panel.getByTestId("git-account-row")).toBeChecked();
  await page.keyboard.press("Escape");
  await expect(panel).toBeHidden();
  await openAccounts(page);
  await expect(panel.getByTestId("git-account-row")).toBeChecked();
  expect(rust.asked).toEqual(["save Work", "choose Work", "put back", "choose Work"]);
});

test("the name a repository had of its own stays in the list after a choice", async ({ page }) => {
  const rust = await gitWithAccounts(page, { accounts: [WORK], own: { label: "Studio", name: "Kim Minji", email: "minji@studio.example" } });
  const panel = await openAccounts(page);
  await expect(panel.getByTestId("git-account-own")).toContainText("minji@studio.example");
  rust.onlyByUndo = "name-and-sign-in";
  await panel.getByTestId("git-account-row").click();
  await expect(panel.getByTestId("git-account-earlier-name")).toHaveText("The name used here before stays in the list as Studio.");
  await expect(panel.getByTestId("git-account-only-undo")).toHaveText("Only “Use the earlier account here” brings back the name or email and the sign-in this repository had before.");
  const kept = panel.getByTestId("git-account-row").filter({ hasText: "minji@studio.example" });
  await expect(kept, "nobody typed it here").toContainText("Kim Minji, minji@studio.example · from a repository");
  await expect(panel.getByTestId("git-account-row").filter({ hasText: "kim@work.example" })).not.toContainText("from a repository");
  await page.keyboard.press("Escape");
  await openAccounts(page);
  await kept.click();
  await expect(panel.getByTestId("git-account-said")).toContainText("This repository now uses Studio.");
});

test("undoing a choice says that the name it kept stays in the list", async ({ page }) => {
  await gitWithAccounts(page, { accounts: [WORK], own: { label: "Studio", name: "Kim Minji", email: "minji@studio.example" } });
  const panel = await openAccounts(page);
  await panel.getByTestId("git-account-row").click();
  await panel.getByTestId("git-account-undo").click();
  await expect(panel.getByTestId("git-account-said")).toHaveText("This repository is back on the earlier account.Studio stays in the list.");
});

test("the way back names the account it leads to, and what it came to is gone at the next opening", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 950 });
  const rust = await gitWithAccounts(page, { accounts: [WORK, CLIENT], chosen: "Work" });
  const panel = await openAccounts(page);
  const press = page.getByTestId("git-account-press");
  const said = panel.getByTestId("git-account-said");
  const undo = panel.getByTestId("git-account-undo");
  const client = panel.getByTestId("git-account-row").filter({ hasText: "Client" });
  /** Every way the panel closes. */
  const closes = [() => page.keyboard.press("Escape"), () => press.click(), () => page.mouse.click(700, 700), () => press.evaluate(() => window.dispatchEvent(new Event("resize")))];
  for (const close of closes) {
    await client.click();
    await expect(undo).toHaveText("Go back to Work");
    await close();
    await expect(panel).toBeHidden();
    await press.click();
    await expect(undo, "the way back outlives the panel").toHaveText("Go back to Work");
    await undo.click();
    await expect(said).toHaveText("Back on Work.");
    await close();
    await expect(panel).toBeHidden();
    await press.click();
    await expect(panel.getByTestId("git-account-row").filter({ hasText: "Work" })).toBeChecked();
    await expect(said).toHaveCount(0);
  }

  // What another program had changed is no account to go back to.
  rust.matches = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(panel.getByTestId("git-account-mismatch")).toBeVisible();
  await client.click();
  await expect(undo).toHaveText("Use the earlier account here");
});

test("with the exact lines open the panel scrolls as one and hides no line in a smaller list", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 720 });
  await gitWithAccounts(page, { accounts: [WORK, CLIENT, { ...WORK, label: "Studio", email: "kim@studio.example" }], chosen: "Client" });
  const panel = await openAccounts(page);
  await panel.getByTestId("git-account-show-lines").click();
  const rooms = await panel.evaluate((section) => [section, ...section.querySelectorAll("*")].filter((part) => part.scrollHeight > part.clientHeight + 1 && getComputedStyle(part).overflowY !== "visible").map((part) => (part as HTMLElement).dataset.testid));
  expect(rooms).toEqual(["git-account-scroller"]);
  const fade = () => panel.getByTestId("git-account-scroller").evaluate((room) => getComputedStyle(room).maskImage);
  await expect.poll(fade, { message: "more stands below" }).toContain("linear-gradient");
  const last = panel.getByTestId("git-account-lines").last().locator("li").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await panel.getByTestId("git-account-scroller").evaluate((room) => room.scrollTo(0, room.scrollHeight));
  await expect.poll(fade, { message: "nothing more stands below" }).toBe("none");
});

test("a saved account that could not be chosen is not added again by the next try", async ({ page }) => {
  const rust = await gitWithAccounts(page);
  rust.refuses = "git-settings-busy";
  const panel = await openAccounts(page);
  await panel.getByTestId("git-account-add").click();
  await panel.getByTestId("git-account-email").fill("kim@work.example");
  await panel.getByTestId("git-account-save-here").click();
  await expect(panel.getByRole("alert")).toContainText("Another program is changing this repository's Git settings");
  rust.refuses = null;
  await panel.getByTestId("git-account-save-here").click();
  await expect(panel.getByTestId("git-account-said")).toContainText("now uses Work");
  expect(rust.list).toHaveLength(1);
});

test("with eight accounts in a small window, what a press does stands in sight, in the list and in the form", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  const accounts = Array.from({ length: 8 }, (_, at) => ({ label: `Client ${at + 1}`, email: `kim@client-${at + 1}.example`, signsIn: KEY }));
  await gitWithAccounts(page, { accounts, isHttps: true, more: { unpushed: 2 } });
  const panel = await openAccounts(page);
  const inSight = async (words: string) => expect(panel.getByText(words)).toBeInViewport({ ratio: 1 });
  await inSight("Choose an account and commits here will carry its name and email.");
  await inSight("2 unpushed commits keep their email.");
  const list = panel.getByTestId("git-account-list");
  expect(await list.evaluate((ul) => ul.scrollHeight - ul.clientHeight), "only the panel scrolls").toBe(0);
  const last = panel.getByTestId("git-account-row").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(panel.getByText("The remote's address changes to git@github.com:acme/orders-api.git.").last()).toBeVisible();
  await panel.getByTestId("git-account-remote-change").scrollIntoViewIfNeeded();
  await inSight("Add account");
  await inSight("Remote address");

  // What the press came to lies under the list, so it comes into sight with its way back.
  await panel.getByTestId("git-account-row").first().click();
  await expect(panel.getByTestId("git-account-undo")).toBeInViewport({ ratio: 1 });
  await inSight("The gh command has its own active account.");

  await panel.getByTestId("git-account-add").click();
  await panel.getByTestId("git-account-email").fill("kim@work.example");
  await panel.getByTestId("git-account-whole").click();
  for (const way of ["Saved sign-in", "SSH key"]) {
    await panel.getByRole("radio", { name: way }).click();
    await inSight("With Work, commits here will carry kim@work.example");
    await inSight("2 unpushed commits keep their email.");
    await expect(panel.getByTestId("git-account-save-here")).toBeInViewport({ ratio: 1 });
  }
  await inSight("The remote's address changes from https://github.com/acme/orders-api.git to git@github.com:acme/orders-api.git.");
  const box = (await panel.boundingBox())!;
  expect(box.y + box.height).toBeLessThanOrEqual(720);
});

test("a name changed by another program is told, and one press uses the account again", async ({ page }) => {
  const rust = await gitWithAccounts(page, { accounts: [WORK, CLIENT], chosen: "Work" });
  await expect(page.getByTestId("git-account-press")).toContainText("Work");
  const left = await page.getByTestId("git-account-press").evaluate((box) => box.getBoundingClientRect().left);
  rust.matches = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  const press = page.getByTestId("git-account-press");
  const wrong = press.locator("[data-press-label]");
  await expect(wrong).toHaveText("Wrong account");
  await expect(press).toHaveAccessibleName(/Work is chosen here/);
  const [ink, warning] = await wrong.evaluate((word) => {
    const probe = word.appendChild(document.createElement("i"));
    probe.style.color = "var(--color-status-warning)";
    const inks = [getComputedStyle(word).color, getComputedStyle(probe).color];
    probe.remove();
    return inks;
  });
  expect(ink).toBe(warning);
  expect(await wrong.evaluate((word) => word.scrollWidth <= word.clientWidth), "the whole word stands").toBe(true);
  expect(await press.evaluate((box) => box.getBoundingClientRect().left), "no press beside it moves").toBe(left);
  const panel = await openAccounts(page);
  await expect(panel.getByTestId("git-account-mismatch")).toContainText("Work is chosen here, but the next commit would be by");
  await panel.getByTestId("git-account-add").click();
  await panel.getByTestId("git-account-email").fill("kim@third.example");
  await expect(panel.getByTestId("git-account-filled")).toContainText("Name Kim,");
  await panel.getByTestId("git-account-back").click();
  await panel.getByTestId("git-account-use-again").click();
  await expect(panel.getByTestId("git-account-mismatch")).toHaveCount(0);
  await expect(panel.getByTestId("git-account-said")).toContainText("Work");
  rust.matches = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(panel.getByTestId("git-account-mismatch")).toBeVisible();
  await expect(panel.getByTestId("git-account-said"), "an earlier press no longer says that the account is in use").toHaveCount(0);
  expect(rust.asked).toEqual(["choose Work"]);
});

test("the commit form says that the next commit is not the chosen account's, and one press uses it again", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 950 });
  const rust = await commitFormWithAccounts(page, { accounts: [WORK, CLIENT], chosen: "Work" });
  const line = page.getByTestId("git-commit-place").getByTestId("git-commit-account-mismatch");
  await expect(page.getByTestId("git-commit")).toBeVisible();
  await expect(line).toHaveCount(0);
  const comeBack = (matches: boolean) => {
    rust.matches = matches;
    return page.evaluate(() => window.dispatchEvent(new Event("focus")));
  };
  for (const _ of ["once", "twice"]) {
    await comeBack(false);
    await expect(line).toContainText("Work is chosen here, but the next commit would be by Mina · me@x.example");
    await expect(page.getByTestId("git-commit-name"), "one line says whose it is").toHaveCount(0);
    await line.getByTestId("git-commit-account-again").click();
    await expect(line).toHaveCount(0);
  }
  await comeBack(false);
  rust.refuses = "git-account-settings-overruled";
  await line.getByTestId("git-commit-account-again").click();
  await expect(line.getByRole("alert")).toContainText("Nothing was written.");
  await line.getByTestId("git-commit-account-change").click();
  const panel = page.getByTestId("git-account-panel");
  await expect(panel.getByTestId("git-account-mismatch")).toBeVisible();
  rust.refuses = null;
  await panel.getByTestId("git-account-row").last().click();
  await expect(line).toHaveCount(0);
  expect(rust.asked).toEqual(["choose Work", "choose Work", "choose Work", "choose Client"]);
});

test("a merge that waits for its commit says it too", async ({ page }) => {
  const rust = await answerAccounts(page, { accounts: [WORK], chosen: "Work" });
  rust.matches = false;
  const stopped = stoppedAt("every shape");
  await answerRepository(page, { changes: [changesWith(stopped.files.map((file) => rowLike("src/app.ts", file.path, { change: "conflict", noTick: "conflict", startsTicked: false })), { branch: "main", operation: "merge" })] });
  await answerMerge(page, { stopped, lines: conflictLines("every shape") });
  await openGit(page);
  const merge = page.getByTestId("git-stopped");
  await expect(merge.getByTestId("git-commit-account-mismatch")).toContainText("Work is chosen here");
  await merge.getByTestId("git-commit-account-again").click();
  await expect(merge.getByTestId("git-commit-account-mismatch")).toHaveCount(0);
});

test("only for a remote at GitHub the result says that gh has an account of its own", async ({ page }) => {
  const rust = await gitWithAccounts(page, { accounts: [WORK, CLIENT], more: { remoteHost: "gitlab.com" } });
  const panel = await openAccounts(page);
  await panel.getByTestId("git-account-row").first().click();
  await expect(panel.getByTestId("git-account-said")).toContainText("This repository now uses Work.");
  await expect(panel.getByTestId("git-account-said")).not.toContainText("gh command");
  rust.more = { remoteHost: "github.com" };
  await panel.getByTestId("git-account-row").last().click();
  await expect(panel.getByTestId("git-account-said")).toContainText("The gh command has its own active account.");
});

test("what keeps an account from signing in stands in the panel and beside the press that adds one", async ({ page }) => {
  const rust = await gitWithAccounts(page, { accounts: [WORK], chosen: "Work", more: { variable: "GIT_SSH_COMMAND", unusableKey: { path: "/Users/kim/keys/work", file: "open-to-others" }, leftUserName: { host: "github.com" } } });
  const panel = await openAccounts(page);
  await expect(panel.getByTestId("git-account-key-unusable")).toContainText("Other users of this computer can open the key file /Users/kim/keys/work");
  await expect(panel.getByTestId("git-account-left-user")).toContainText("name a user to sign in as at github.com");
  await panel.getByTestId("git-account-add").click();
  await expect(panel.getByTestId("git-account-form-variable")).toContainText("Atlas was started with GIT_SSH_COMMAND set");
  await panel.getByTestId("git-account-whole").click();
  await panel.getByRole("radio", { name: "SSH key" }).click();
  await expect(panel.getByTestId("git-account-key-locked")).toContainText("works only while it is unlocked");
  await panel.getByTestId("git-account-cancel").click();

  rust.left = ["core.sshCommand"];
  await panel.getByTestId("git-account-row").click();
  await panel.getByTestId("git-account-undo").click();
  await expect(panel.getByTestId("git-account-said")).toHaveText("Put back, except what another program has changed since: core.sshCommand.");
});

test("the exact lines stand behind a press, and a key the repository names itself waits for one", async ({ page }) => {
  const rust = await gitWithAccounts(page, { accounts: [WORK], chosen: "Work", more: { program: { key: "/Users/kim/keys/other" } } });
  const panel = await openAccounts(page);
  await expect(panel.getByTestId("git-account-lines")).toHaveCount(0);
  await panel.getByTestId("git-account-show-lines").click();
  await expect(panel.getByTestId("git-account-lines")).toContainText("core.sshCommand = ssh -i '/Users/kim/keys/work'");
  await expect(panel.getByTestId("git-account-program")).toContainText("/Users/kim/keys/other");
  await panel.getByTestId("git-account-use-key").click();
  await expect(panel.getByTestId("git-account-program")).toHaveCount(0);
  expect(rust.asked).toEqual(["accept /Users/kim/keys/other"]);
});

test("an address that holds a password keeps its sign-in, and the panel says why before the press", async ({ page }) => {
  await gitWithAccounts(page, { accounts: [WORK], more: { signInKept: "in-address" } });
  const panel = await openAccounts(page);
  await expect(panel).toContainText("so Atlas leaves the address and the sign-in as they are");
  await expect(panel).not.toContainText("will try that account first");
});

test("Settings lists, edits and removes an account, and says that no repository changes", async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 950 });
  const rust = await gitWithAccounts(page, { accounts: [WORK, CLIENT], chosen: "Work" });
  const panel = await openAccounts(page);
  await panel.getByTestId("git-account-manage").click();
  const pane = page.getByTestId("app-settings-git-accounts");
  await expect(pane.getByTestId("git-accounts-row")).toHaveCount(2);
  await pane.getByTestId("git-accounts-edit").first().click();
  await pane.getByTestId("git-account-label").fill("Acme");
  await expect(pane).toContainText("keep their settings until you choose it there again");
  await pane.getByTestId("git-accounts-save").click();
  await expect(pane.getByTestId("git-accounts-said")).toContainText("Saved Acme.");
  await expect(pane.getByTestId("git-accounts-row").first()).toContainText("Acme");

  await pane.getByTestId("git-accounts-remove").last().click();
  await expect(pane).toContainText("It only leaves this list. Repositories that use it stay as they are.");
  await pane.getByTestId("git-accounts-remove-sure").click();
  await expect(pane.getByTestId("git-accounts-row")).toHaveCount(1);

  await pane.getByTestId("git-accounts-add").click();
  await pane.getByTestId("git-account-email").fill("kim@other.example");
  await pane.getByTestId("git-account-whole").click();
  await pane.getByRole("radio", { name: "SSH key" }).click();
  await expect(pane.getByTestId("git-accounts-save")).toHaveAttribute("aria-disabled", "true");
  await pane.getByTestId("git-account-pick-key").click();
  await expect(pane.getByTestId("git-account-key")).toHaveText("/Users/kim/keys/work");
  await pane.getByTestId("git-accounts-save").click();
  await expect(pane.getByTestId("git-accounts-row")).toHaveCount(2);
  expect(rust.asked, "no repository was asked for a choice").toEqual(["save Acme", "remove", "save Other"]);
});
