import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../../desktop-rail-arrival-harness";
import { HEALTHY_VAULT } from "../../fixtures/broken-vault";

const REFUND = [
  "---",
  "kind: capability",
  "slug: capabilities/refund",
  "title: Refund",
  "domain: orders",
  "uid: 77777777-7777-4777-8777-777777777777",
  "---",
  "",
  "## Rule",
  "",
  "Money goes back to the **card** the order was paid with.",
  "",
].join("\n");

async function openRefund(page: Page, refund = REFUND) {
  await installDesktopRailRuntime(page, { ...HEALTHY_VAULT, "capabilities/refund.md": refund }, undefined, { replaceFixture: true, writable: true });
  await mountDesktopVault(page, "en");
  await page.goto("/en/docs/?guides=off&slug=capabilities%2Frefund");
  await expect(page.getByTestId("docs-editor-path")).toHaveText("capabilities/refund.md", { timeout: 20_000 });
  await expect(page.getByTestId("cold-start-cover")).toHaveCount(0);
}

const editor = (page: Page) => page.getByLabel("Markdown editor");
const mode = (page: Page, name: "Preview" | "Edit") => page.getByTestId("docs-editor-mode").getByText(name, { exact: true });

async function typeDraft(page: Page) {
  await mode(page, "Edit").click();
  await expect(editor(page)).toHaveValue(/Money goes back/);
  await editor(page).press("Meta+ArrowDown");
  await editor(page).pressSequentially("A draft line nobody saved.");
}

test("a renamed document keeps the text that was typed and not saved", async ({ page }) => {
  await openRefund(page);
  await typeDraft(page);
  await mode(page, "Preview").click();
  await page.getByTestId("docs-file-rename").click();
  await page.getByTestId("docs-rename-input").fill("refund-renamed");
  await page.getByTestId("docs-rename-confirm").click();
  await expect(page.getByTestId("docs-rename-dialog")).toBeHidden();
  await expect(page.getByTestId("docs-editor-path")).toHaveText("capabilities/refund-renamed.md");
  if (!(await editor(page).isVisible())) await mode(page, "Edit").click();
  await expect(editor(page)).toHaveValue(/slug: capabilities\/refund-renamed[\s\S]*A draft line nobody saved\./);
  // The moved draft is an edit of the moved file: saving it asks nothing and refuses nothing.
  await editor(page).press("Meta+s");
  await mode(page, "Preview").click();
  await expect(page.getByTestId("docs-local-synced")).toBeVisible();
  await expect(page.locator("[data-docs-viewer]")).toContainText("A draft line nobody saved.");
});

test("a concept written by hand saves twice, and the editor shows the uid its first save gave it", async ({ page }) => {
  await openRefund(page, REFUND.replace(/^uid: .*\n/m, ""));
  await typeDraft(page);
  await editor(page).press("Meta+s");
  await expect(editor(page)).toHaveValue(/^uid: [0-9a-f-]{36}$/m);
  await expect(editor(page)).toHaveValue(/A draft line nobody saved\.$/);
  const uid = (await editor(page).inputValue()).match(/^uid: .*$/m)?.[0] ?? "";
  // The caret is still by the last word typed, so typing goes on where it was.
  await editor(page).pressSequentially(" And one more.");
  await editor(page).press("Meta+s");
  await mode(page, "Preview").click();
  await expect(page.getByTestId("docs-local-synced")).toBeVisible();
  await expect(page.locator("[data-docs-viewer]")).toContainText("A draft line nobody saved. And one more.");
  await mode(page, "Edit").click();
  await expect(editor(page)).toHaveValue(new RegExp(`^${uid}$`, "m"));

  // The uid line taken out comes back; another one is refused, and the notice says how to go on.
  await editor(page).fill((await editor(page).inputValue()).replace(`${uid}\n`, ""));
  await editor(page).press("Meta+s");
  await expect(editor(page)).toHaveValue(new RegExp(`^${uid}$`, "m"));
  await editor(page).fill((await editor(page).inputValue()).replace(uid, "uid: 88888888-8888-4888-8888-888888888888"));
  await editor(page).press("Meta+s");
  await expect(page.getByText("delete only that line and save", { exact: false })).toBeVisible();
  // A block broken by accident is named, not a uid line nobody touched.
  await editor(page).fill((await editor(page).inputValue()).replace(/^kind: .*\nslug: .*\n/m, "").replace(/^uid: .*\n/m, ""));
  await editor(page).press("Meta+s");
  await expect(page.getByText("Put back the kind line", { exact: false })).toBeVisible();
});

test("Preview draws the text that is not saved yet and does not call it synced", async ({ page }) => {
  await openRefund(page);
  await typeDraft(page);
  await mode(page, "Preview").click();
  await expect(page.locator("[data-docs-viewer]")).toContainText("A draft line nobody saved.");
  await expect(page.getByTestId("docs-unsaved")).toBeVisible();
  await expect(page.getByTestId("docs-local-synced")).toHaveCount(0);
});

test("Find tags stays open on tags, and Shift with the search key opens the commands", async ({ page }) => {
  await openRefund(page);
  await page.keyboard.press("Meta+Shift+p");
  const field = page.getByRole("dialog").locator('input[type="text"]');
  await expect(field).toBeVisible();
  expect.soft(await field.inputValue()).toBe("> ");
  await field.fill("> Find tags");
  await page.keyboard.press("Enter");
  await expect(field).toHaveValue("#");
});

test("a printed document is dark text on white", async ({ page }) => {
  await openRefund(page);
  await page.emulateMedia({ media: "print" });
  const pale = await page.locator("[data-docs-viewer]").evaluate((box) => {
    const luminance = (colour: string) => {
      const [r, g, b] = colour.match(/[\d.]+/gu)!.map(Number);
      return (0.2126 * r! + 0.7152 * g! + 0.0722 * b!) / 255;
    };
    return [...box.querySelectorAll("h1,h2,p,strong,li")]
      .map((element) => ({ tag: element.tagName, colour: getComputedStyle(element).color }))
      .filter(({ colour }) => luminance(colour) > 0.5);
  });
  expect(pale).toEqual([]);
});

test("the copied place of a document is its file, which means something outside this window", async ({ page, context }) => {
  await context.grantPermissions(["clipboard-read", "clipboard-write"]);
  await openRefund(page);
  await page.keyboard.press("Meta+k");
  await page.getByRole("dialog").locator('input[type="text"]').fill("> Copy");
  await page.getByRole("option").first().click();
  await expect.poll(() => page.evaluate(() => navigator.clipboard.readText())).toContain("capabilities/refund.md");
});

test("a document saved as HTML goes through the app's save panel, and the screen says its name", async ({ page }) => {
  await openRefund(page);
  await page.keyboard.press("Meta+k");
  await page.getByRole("dialog").locator('input[type="text"]').fill("> HTML");
  await page.keyboard.press("Enter");
  await expect(page.getByText("Saved: capabilities-refund.html")).toBeVisible();
  const saved = await page.evaluate(() =>
    (window as unknown as { __savedTextFiles: { fileName: string; text: string }[] }).__savedTextFiles);
  expect(saved).toEqual([{ fileName: "capabilities-refund.html", text: expect.stringContaining("Money goes back to the") }]);
});
