import { expect, test, type Page } from "@playwright/test";

import { seedFirstRunSeen } from "../first-run-seed";
import { installLibraryWorkHarness } from "../library-work-harness";
import { FIXTURE_OVERVIEW, stubOrganizationBridge } from "./organization-bridge";
import { ORGANIZATION_FOLDER, showList } from "./organization-screen-harness";
import { done, requests, say, SHOP, standInForJobs } from "./taught-jobs-stand-in";

/**
 * A job started from the work a person reads on Organization: the field arrives filled, its file names
 * the work, the band opens what was taught, and an earlier job is tied to a work and let go again.
 */
const REFUNDS = "organization/work/refund-approval";
const FILLED = "Refund approval\nRefund threshold: 700\nClaims database, Who owns it: Claims team lead\nUses: Claims database\n";
const rule = { decidedBy: "Owner", typedBy: "Owner", day: "2026-12-24", question: null, replaces: null, number: 1, about: "Job", words: "Do it.", isJobSentence: true };

/** The organization open on its bands, with a job taught before for each of `names`. */
async function openBands(page: Page, names: readonly string[] = []) {
  await page.setViewportSize({ width: 1440, height: 900 });
  await seedFirstRunSeen(page);
  const paths = names.map((name) => `organization/rules/${name}.md`);
  const files = Object.fromEntries(names.map((name, at) => [paths[at], `---\ntype: rules\ntitle: "${name.normalize("NFC")}"\n---\n\n# ${name}\n`]));
  const harness = await installLibraryWorkHarness(page, { files: { ...ORGANIZATION_FOLDER, ...files }, runtimeIds: ["claude-acp"], listsConversations: true });
  await stubOrganizationBridge(page, FIXTURE_OVERVIEW, {});
  const { jobs } = await standInForJobs(page, harness, FIXTURE_OVERVIEW.documents);
  names.forEach((name, at) => { jobs[SHOP]![paths[at]!] = { name: name.normalize("NFC"), rules: [rule] }; });
  await page.goto("/en/?guides=off");
  await page.getByTestId("first-run-open").click();
  await page.waitForURL(/\/en\/today\/$/, { timeout: 30_000 });
  await toOrganization(page);
  await showList(page);
  return { harness, file: async (name: string) => (await harness.snapshot(page)).files[`organization/rules/${name}.md`] };
}

const toOrganization = (page: Page) => page.getByTestId("app-nav-rail-item-organization").click();
const press = (page: Page) => page.locator(`[data-testid="organization-band"][data-slug="${REFUNDS}"]`).getByTestId("organization-band-teach");
const field = (page: Page) => page.getByTestId("teach-first").getByRole("textbox");

test("a work is taught from its band, and its band opens the job from then on", async ({ page }) => {
  const { harness, file } = await openBands(page);
  await expect(press(page)).toHaveAccessibleName("Refund approval, Teach the AI this work");
  await press(page).click();
  await page.waitForURL(/\/en\/teach\/\?work=/);

  await test.step("the field holds what is settled, and says what was left out", async () => {
    await expect(page.getByRole("heading", { name: "Refund approval: how is it done?" })).toBeVisible();
    await expect(field(page)).toHaveValue(FILLED);
    await expect(field(page)).toBeFocused();
    expect(await field(page).evaluate((element: HTMLTextAreaElement) => element.selectionStart)).toBe(FILLED.length);
    await expect(page.getByTestId("teach-came-from")).toContainText("Left out, because the sources disagree: ");
    await expect(page.getByTestId("teach-came-from")).not.toContainText("Ledger access");
    await requests(page, harness).toBe(0);
    // Read again, the page fills the same words.
    await page.reload();
    await expect(field(page)).toHaveValue(FILLED);
  });

  await test.step("the job's file names the work once an answer is kept", async () => {
    await page.keyboard.type("It takes 9 days.");
    await expect(field(page)).toHaveValue(`${FILLED}It takes 9 days.`);
    await page.getByTestId("teach-begin").click();
    await requests(page, harness).toBe(1);
    await say(page, harness, [{ job: { name: "Refunds", stop: null, needs: null } }, { questions: [{ about: "Limit", question: "Up to how much?", cases: [], disagree: [] }] }, done(1, "[[Limit]]", ["Limit"]), done(2, "a"), done(3, "b"), done(4, "c")]);
    await expect(page.getByTestId("teach-row")).toHaveCount(4);
    await expect(page).toHaveURL(/\/en\/teach\/$/);
    await page.getByTestId("teach-ask").getByRole("textbox", { name: "Up to how much?" }).fill("700");
    await page.getByTestId("teach-ask").getByRole("textbox", { name: "Your name or role" }).fill("Owner");
    await page.getByTestId("teach-keep").click();
    await expect.poll(() => file("Refunds")).toContain(`title: "Refunds"\nwork: "${REFUNDS}"\n`);
  });

  await toOrganization(page);
  await expect(press(page)).toHaveAccessibleName("Refund approval, Open what you taught");
  await press(page).click();
  await expect(page.getByRole("tab", { name: "Refunds" })).toHaveAttribute("aria-selected", "true");
});

test("a work brought to Teach the AI takes no typed words with it, and leaves nothing when it is cancelled", async ({ page }) => {
  // The job's name is the work's: names tie nothing.
  const { harness } = await openBands(page, ["Refund approval"]);
  await expect(press(page)).toHaveAttribute("data-taught", "false");
  await press(page).click();
  await expect(field(page)).toHaveValue(FILLED);
  await page.getByRole("button", { name: "Cancel", exact: true }).click();
  await page.getByTestId("teach-add").click();
  await expect(field(page)).toHaveValue("");
  expect((await harness.snapshot(page)).writes).toEqual([]);

  await field(page).fill("Half a sen");
  await toOrganization(page);
  await press(page).click();
  await expect(field(page)).toHaveValue("Half a sen");
  await expect(page.getByTestId("teach-kept-typed")).toContainText("left as it is");
  const replace = page.getByRole("button", { name: "Replace with Refund approval" });
  // Taken back with the key, from the field it filled, and from the notice.
  for (const undo of [() => page.keyboard.press("ControlOrMeta+z"), () => page.getByRole("button", { name: "Undo", exact: true }).click()]) {
    await replace.click();
    await expect(field(page)).toHaveValue(FILLED);
    await expect(field(page)).toBeFocused();
    const notice = page.getByText("Your text was replaced with Refund approval");
    await expect(notice).toBeVisible();
    await undo();
    await expect(field(page)).toHaveValue("Half a sen");
    await expect(notice).toHaveCount(0);
  }
  await expect(page.getByTestId("teach-taught-before")).toContainText("If you already taught Refund approval");
  await replace.click();
  await expect(field(page)).toHaveValue(FILLED);
  // An emptied field is any job again.
  await field(page).fill("");
  await expect(page.getByRole("heading", { name: "Which job should it learn?" })).toBeVisible();
  await expect(page).toHaveURL(/\/en\/teach\/$/);
  await toOrganization(page);
  await expect(press(page)).toHaveAttribute("data-taught", "false");
});

test("a job taught before is tied to the work, undone, tied and let go, byte for byte", async ({ page }) => {
  // A name another program wrote decomposed.
  const name = "환불 답장".normalize("NFD");
  const { file } = await openBands(page, [name, "Weekly report"]);
  const before = await file(name);
  const choose = async () => {
    await press(page).click();
    await page.getByTestId("teach-pick-job").click();
    await expect(page.getByRole("menuitem")).toHaveCount(2);
    await page.getByRole("menuitem", { name: "환불 답장" }).click();
    await expect(page.getByRole("tab", { name: "환불 답장" })).toBeFocused();
    await expect(page.getByText("환불 답장 is now linked to Refund approval")).toBeVisible();
    expect(await file(name)).toBe(before!.replace("\n---\n\n#", `\nwork: "${REFUNDS}"\n---\n\n#`));
  };
  await choose();
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect.poll(() => file(name)).toBe(before);
  await toOrganization(page);
  await expect(press(page)).toHaveAttribute("data-taught", "false");

  await choose();
  await toOrganization(page);
  await expect(press(page)).toHaveAttribute("data-taught", "true");
  await press(page).click();
  await page.getByRole("tab", { name: "환불 답장" }).click();
  await page.getByRole("menuitem", { name: "Unlink from the organization's work Refund approval" }).click();
  await expect(page.getByText("환불 답장 is no longer linked")).toBeVisible();
  expect(await file(name)).toBe(before);
});
