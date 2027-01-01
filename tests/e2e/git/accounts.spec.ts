import { expect, test } from "@playwright/test";

import { gitWithAccounts, KEY, openAccounts, SAVED } from "./accounts-fixture";

/** The accounts of this computer, at the end of Git's bar and in Settings. What each press writes is `git-review`'s own tests. */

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
  await expect(panel.getByTestId("git-account-said")).toHaveText("This repository is back on the earlier account.");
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
  await inSight("Add account");
  await inSight("Remote address");
  const last = panel.getByTestId("git-account-row").last();
  await last.scrollIntoViewIfNeeded();
  await expect(last).toBeInViewport({ ratio: 1 });
  await expect(panel.getByText("The remote's address changes to git@github.com:acme/orders-api.git.").last()).toBeVisible();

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
  rust.matches = false;
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(page.getByTestId("git-account-press")).not.toContainText("Work is");
  const panel = await openAccounts(page);
  await expect(panel.getByTestId("git-account-mismatch")).toContainText("Work is chosen here, but the next commit would be by");
  await panel.getByTestId("git-account-add").click();
  await panel.getByTestId("git-account-email").fill("kim@third.example");
  await expect(panel.getByTestId("git-account-filled")).toContainText("Name Kim,");
  await panel.getByTestId("git-account-back").click();
  await panel.getByTestId("git-account-use-again").click();
  await expect(panel.getByTestId("git-account-mismatch")).toHaveCount(0);
  expect(rust.asked).toEqual(["choose Work"]);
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
