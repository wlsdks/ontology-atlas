import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../../desktop-rail-arrival-harness";
import { HEALTHY_VAULT } from "../../fixtures/broken-vault";

const PATH = "capabilities/refund.md";
const QUESTION = "How many times may one order be refunded in part?";
const REFUND = [
  "---",
  "kind: capability",
  "slug: capabilities/refund",
  "title: Refund",
  "display_en: Refund handling",
  "domain: orders",
  "uid: 8c1f0a52-3d64-4b7e-9a11-5e0b7c2d4f60",
  "review_state: human_decides",
  `review_note: "${QUESTION}"`,
  "---",
  "",
  "Money goes back to the card the order was paid with.",
  "",
].join("\n");

async function openRefund(page: Page) {
  await installDesktopRailRuntime(page, { ...HEALTHY_VAULT, [PATH]: REFUND }, undefined, { replaceFixture: true, writable: true });
  await mountDesktopVault(page, "en");
  await page.goto("/en/docs/?guides=off&slug=capabilities%2Frefund");
  await expect(page.getByTestId("docs-band")).toContainText(QUESTION, { timeout: 20_000 });
  await expect(page.getByTestId("cold-start-cover")).toHaveCount(0);
}

type StubFiles = Record<string, string>;
const onDisk = (page: Page) => page.evaluate((path) => (window as unknown as { __stubFiles: StubFiles }).__stubFiles[path]!, PATH);

test("deciding a question removes it from the file, says so under the document's name, and can be undone", async ({ page }) => {
  await openRefund(page);
  // The button says what it does before the press.
  await expect(page.getByTestId("docs-band")).toContainText("This removes the question.");
  for (let round = 0; round < 2; round += 1) {
    await page.getByTestId("doc-review-release").click();
    await expect(page.getByTestId("docs-band")).toHaveCount(0);
    expect(await onDisk(page)).not.toContain(QUESTION);
    const notice = page.locator("[data-sonner-toast]").filter({ hasText: "The question is gone." });
    await expect(notice).toContainText("Refund handling");
    await notice.getByRole("button", { name: "Undo" }).click();
    await expect(notice).toHaveCount(0);
    await expect(page.getByTestId("docs-band")).toContainText(QUESTION);
    expect(await onDisk(page)).toContain(QUESTION);
  }
});

test("the question stays in view while its answer is written, and the file changing meanwhile takes no words", async ({ page }) => {
  await openRefund(page);
  await page.getByTestId("docs-edit").click();
  await expect(page.getByTestId("docs-editor-note")).toHaveText(QUESTION);
  await expect(page.getByLabel("Markdown editor")).toBeFocused();
  await page.keyboard.type("At most three times. ");
  await page.evaluate((path) => {
    const files = (window as unknown as { __stubFiles: StubFiles }).__stubFiles;
    files[path] = `${files[path]}\nAnother program wrote this.\n`;
  }, PATH);
  await page.keyboard.press("Meta+s");
  await expect(page.getByTestId("editor-conflict")).toBeVisible();
  await expect(page.getByTestId("docs-save-state")).toHaveText("Not saved");
  await expect(page.getByLabel("Markdown editor")).toHaveValue(/At most three times\. Money goes back/);
  await page.getByRole("button", { name: "Save my text" }).click();
  await expect(page.getByTestId("docs-save-state")).toHaveText("Saved");
  expect(await onDisk(page)).toContain("At most three times.");
});
