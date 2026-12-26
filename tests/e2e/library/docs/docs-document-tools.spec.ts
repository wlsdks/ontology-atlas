import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault, readDesktopFile, removeDesktopFile, renameDesktopFile, writeDesktopFile } from "../../desktop-rail-arrival-harness";
import { HEALTHY_VAULT } from "../../fixtures/broken-vault";

/** `capabilities/payment` of the folder has this uid too, as a copied file does. */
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
const saveState = (page: Page) => page.getByTestId("docs-save-state");

async function typeDraft(page: Page) {
  await page.getByTestId("docs-edit").click();
  await expect(editor(page)).toHaveValue(/Money goes back/);
  await editor(page).press(process.platform === "darwin" ? "Meta+ArrowDown" : "Control+End");
  await editor(page).pressSequentially("A draft line nobody saved.");
  await expect(saveState(page)).toHaveText("Not saved");
  // The words are kept for the next start a moment after the last key.
  await expect.poll(() => page.evaluate(() => Object.values(localStorage).some((kept) => kept.includes("A draft line nobody saved.")))).toBe(true);
}

/** The app closed and opened again: the document is read, and the words wait. */
async function startAgain(page: Page) {
  await page.reload();
  await expect(page.getByTestId("docs-unsaved")).toHaveText("You have unsaved text", { timeout: 20_000 });
  await expect(page.getByTestId("cold-start-cover")).toHaveCount(0);
}

test("a renamed document keeps the text that was typed and not saved", async ({ page }) => {
  await openRefund(page);
  await typeDraft(page);
  await startAgain(page);
  await page.getByTestId("docs-file-rename").click();
  await page.getByTestId("docs-rename-input").fill("refund-renamed");
  await page.getByTestId("docs-rename-confirm").click();
  await expect(page.getByTestId("docs-rename-dialog")).toBeHidden();
  await expect(page.getByTestId("docs-editor-path")).toHaveText("capabilities/refund-renamed.md");
  await page.getByTestId("docs-edit").click();
  await expect(editor(page)).toHaveValue(/slug: capabilities\/refund-renamed[\s\S]*A draft line nobody saved\./);
  // The moved draft is an edit of the moved file: saving it asks nothing and refuses nothing.
  await editor(page).press("Meta+s");
  await expect(saveState(page)).toHaveText("Saved");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("[data-docs-viewer]")).toContainText("A draft line nobody saved.");
  await expect(page.getByTestId("docs-unsaved")).toHaveCount(0);
});

test("the reader draws the text that is not saved yet and says so", async ({ page }) => {
  await openRefund(page);
  await typeDraft(page);
  await startAgain(page);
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
  await expect(saveState(page)).toHaveText("Saved");
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.locator("[data-docs-viewer]")).toContainText("A draft line nobody saved. And one more.");
  await page.getByRole("button", { name: "Edit", exact: true }).click();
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

test("words over a document something else deleted stay, and are saved as a document again", async ({ page }) => {
  await openRefund(page);
  await typeDraft(page);
  await removeDesktopFile(page, "capabilities/refund.md");
  await expect(page.getByTestId("editor-gone")).toContainText("The document is no longer in the folder.");
  await expect(editor(page)).toHaveValue(/A draft line nobody saved\.$/);
  await page.getByRole("button", { name: "Save as a new document" }).click();
  await expect(page.getByTestId("editor-gone")).toHaveCount(0);
  await expect(saveState(page)).toHaveText("Saved");
  expect(await readDesktopFile(page, "capabilities/refund.md")).toMatch(/A draft line nobody saved\.$/);
  expect(await readDesktopFile(page, "capabilities/payment.md")).toBe(HEALTHY_VAULT["capabilities/payment.md"]);
});

test("news of other files stays at the foot of the document being written, off every button", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await openRefund(page);
  await typeDraft(page);
  await writeDesktopFile(page, "capabilities/refund.md", `${REFUND}\nChanged outside.\n`);
  for (const name of ["one", "two", "three", "four", "five"]) await writeDesktopFile(page, `capabilities/${name}.md`, REFUND.replace("Refund", name));
  await expect(page.getByTestId("editor-conflict")).toBeVisible();
  const toast = page.locator('[data-sonner-toast][data-front="true"]').filter({ hasText: "outside" });
  await expect(toast).toBeVisible();
  const covered = () => toast.evaluate((element) => {
    const box = element.getBoundingClientRect();
    const buttons = [...document.querySelectorAll<HTMLElement>("button, a[href]")].filter((button) => !button.closest("[data-sonner-toaster]") && button.checkVisibility());
    return {
      isLow: box.top > window.innerHeight / 2,
      over: buttons.filter((button) => {
        const at = button.getBoundingClientRect();
        return at.width > 0 && at.left < box.right && at.right > box.left && at.top < box.bottom && at.bottom > box.top;
      }).map((button) => button.textContent),
    };
  });
  await expect.poll(covered).toEqual({ isLow: true, over: [] });
});

test("words over a document copied outside and then deleted never go into the copy", async ({ page }) => {
  await openRefund(page);
  await typeDraft(page);
  await writeDesktopFile(page, "capabilities/refund-copy.md", REFUND);
  await expect(page.getByTestId("docs-vault-tree").getByText("Refund")).toHaveCount(2);
  await removeDesktopFile(page, "capabilities/refund.md");
  await expect(page.getByTestId("editor-gone")).toBeVisible();
  await editor(page).press("Meta+s");
  await expect(saveState(page)).toHaveText("Saved");
  expect(await readDesktopFile(page, "capabilities/refund-copy.md")).toBe(REFUND);
  expect(await readDesktopFile(page, "capabilities/refund.md")).toMatch(/A draft line nobody saved\.$/);
});

test("words over a concept renamed outside go on in its file under the new name", async ({ page }) => {
  await openRefund(page);
  await typeDraft(page);
  await renameDesktopFile(page, "capabilities/refund.md", "capabilities/money-back.md");
  await expect(page).toHaveURL(/slug=capabilities(%2F|\/)money-back/);
  await expect(editor(page)).toHaveValue(/A draft line nobody saved\.$/);
  await editor(page).press("Meta+s");
  await expect(saveState(page)).toHaveText("Saved");
  const [left, renamed, twin] = await Promise.all(["refund", "money-back", "payment"].map((name) => readDesktopFile(page, `capabilities/${name}.md`)));
  expect(left).toBeNull();
  expect(renamed).toMatch(/uid: 77777777-7777-4777-8777-777777777777[\s\S]*A draft line nobody saved\.$/);
  expect(twin).toBe(HEALTHY_VAULT["capabilities/payment.md"]);
});

test("a document in Windows line endings changes by the one line typed in", async ({ page }) => {
  const windows = REFUND.replaceAll("\n", "\r\n");
  await openRefund(page, windows);
  await page.getByTestId("docs-edit").click();
  await expect(editor(page)).toHaveValue(REFUND);
  await editor(page).fill(REFUND.replace("**card**", "**cards**"));
  await editor(page).press("Meta+s");
  await expect(saveState(page)).toHaveText("Saved");
  expect(await readDesktopFile(page, "capabilities/refund.md")).toBe(windows.replace("**card**", "**cards**"));
});

test("a line that cannot be read leads to its place in the editor, and saving it takes the message away", async ({ page }) => {
  const broken = REFUND.replace("domain: orders", "domain: orders\nelements: [elements/record");
  await installDesktopRailRuntime(page, { ...HEALTHY_VAULT, "capabilities/refund.md": broken }, undefined, { replaceFixture: true, writable: true });
  await mountDesktopVault(page, "en");
  await page.goto("/en/docs/?guides=off&slug=capabilities%2Frefund");
  await expect(page.getByTestId("docs-band")).toContainText("Line 6 opens [ and never closes it", { timeout: 20_000 });
  await expect(page.getByTestId("cold-start-cover")).toHaveCount(0);
  await page.getByTestId("docs-fix-line").click();
  const selected = () => editor(page).evaluate((field: HTMLTextAreaElement) => field.value.slice(field.selectionStart, field.selectionEnd));
  await expect.poll(selected).toBe("elements: [elements/record");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.type("]");
  await page.keyboard.press("Meta+s");
  await expect(saveState(page)).toHaveText("Saved");
  await expect(page.getByTestId("docs-editor-note")).toHaveCount(0);
  await page.getByRole("button", { name: "Close", exact: true }).click();
  await expect(page.getByTestId("docs-reading-title")).toBeVisible();
  await expect(page.getByTestId("docs-band")).toHaveCount(0);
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

test("the control that copies a section's place shows under the pointer and on keyboard focus", async ({ page }) => {
  await openRefund(page);
  const heading = page.locator("[data-docs-viewer]").getByRole("heading", { name: "Rule" });
  const copy = heading.getByRole("button", { name: "Copy the file path of this section" });
  await expect(copy).toHaveCSS("opacity", "0");
  await heading.hover();
  await expect(copy).toHaveCSS("opacity", "1");
  await page.mouse.move(0, 0);
  await expect(copy).toHaveCSS("opacity", "0");
  await page.keyboard.press("Tab");
  await copy.focus();
  await expect(copy).toHaveCSS("opacity", "1");
});

test("a link in a table is as tall as a control, so it can be hit", async ({ page }) => {
  await openRefund(page, `${REFUND}\n| Document | Use it for |\n| --- | --- |\n| [Card rules](https://example.com/cards) | Start here |\n`);
  const link = page.locator("[data-docs-viewer]").getByRole("cell").getByRole("link", { name: "Card rules" });
  await expect(link).toBeVisible();
  expect((await link.boundingBox())!.height).toBeGreaterThanOrEqual(32);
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
