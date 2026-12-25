import { expect, test, type Page } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../../desktop-rail-arrival-harness";
import { HEALTHY_VAULT } from "../../fixtures/broken-vault";

const UNTITLED_BODY = "capabilities/refund.md";
const VAULT = {
  ...HEALTHY_VAULT,
  [UNTITLED_BODY]: [
    "---",
    "kind: capability",
    "slug: refund",
    "title: Refund",
    "display_ko: 환불하기",
    "domain: orders",
    "uid: 77777777-7777-4777-8777-777777777777",
    "---",
    "",
    "Money goes back to the card the order was paid with.",
    "",
  ].join("\n"),
};

async function openCheckout(page: Page) {
  await installDesktopRailRuntime(page, VAULT, undefined, { replaceFixture: true });
  await mountDesktopVault(page, "ko");
  await page.goto("/ko/docs/?guides=off&slug=capabilities%2Fcheckout");
  await expect(page.getByTestId("docs-editor-path")).toHaveText("capabilities/checkout.md", {
    timeout: 20_000,
  });
  // The launch cover leaves a frame or two after the document is drawn under it.
  await expect(page.getByTestId("cold-start-cover")).toHaveCount(0);
}

test("the file's rename and delete doors stand beside its name and open product dialogs", async ({
  page,
}) => {
  const nativeDialogs: string[] = [];
  page.on("dialog", (dialog) => {
    nativeDialogs.push(`${dialog.type()}: ${dialog.message()}`);
    void dialog.dismiss();
  });
  await openCheckout(page);

  const geometry = await page.evaluate(() => {
    const measure = (testId: string) => {
      const el = document.querySelector<HTMLElement>(`[data-testid="${testId}"]`);
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
      return {
        left: r.left,
        right: r.right,
        top: r.top,
        bottom: r.bottom,
        width: r.width,
        height: r.height,
        onTop: hit === el || el.contains(hit),
      };
    };
    return {
      holder: measure("doc-holder"),
      path: measure("docs-editor-path"),
      title: measure("docs-reading-title"),
      rename: measure("docs-file-rename"),
      remove: measure("docs-file-delete"),
    };
  });
  console.log("[docs-file-actions/geometry]", JSON.stringify(geometry));
  expect(geometry.rename, "the rename door is on the page").not.toBeNull();
  expect(geometry.remove, "the delete door is on the page").not.toBeNull();
  expect(geometry.title!.top, "the name stands under what holds the document").toBeGreaterThanOrEqual(geometry.holder!.bottom);
  expect(geometry.path!.top, "the file stands under the name").toBeGreaterThanOrEqual(geometry.title!.bottom);
  const name = geometry.holder!;
  for (const door of [geometry.rename!, geometry.remove!]) {
    expect(door.onTop, "the door is what a press at its centre reaches").toBe(true);
    expect(Math.min(door.width, door.height), "the head's icon tile").toBe(32);
    expect(door.left).toBeGreaterThanOrEqual(name.right);
    expect(door.top).toBeLessThan(name.bottom);
    expect(door.bottom).toBeGreaterThan(name.top);
  }

  await page.getByTestId("docs-file-rename").click();
  const rename = page.getByTestId("docs-rename-dialog");
  await expect(rename).toBeVisible();
  await expect(rename).toHaveAttribute("role", "dialog");
  await expect(rename).toHaveAttribute("aria-modal", "true");
  await expect(page.getByTestId("docs-rename-input")).toHaveValue("checkout");
  // A name, not a path: the address it becomes is shown, the folder stays.
  await page.getByTestId("docs-rename-input").fill("Check out");
  await expect(rename).toContainText("capabilities/check-out.md");
  await page.keyboard.press("Escape");
  await expect(rename).toBeHidden();
  await expect(page.getByTestId("docs-file-rename")).toBeFocused();

  await page.getByTestId("docs-file-delete").click();
  const remove = page.getByTestId("docs-delete-dialog");
  await expect(remove).toBeVisible();
  await expect(remove).toHaveAttribute("role", "alertdialog");
  // `domains/orders` contains `checkout`: the confirmation names it before anything is removed.
  await expect(page.getByTestId("docs-delete-referrers")).toContainText("주문");
  await page.getByTestId("docs-delete-cancel").click();
  await expect(remove).toBeHidden();
  await expect(page.getByTestId("docs-editor-path")).toHaveText("capabilities/checkout.md");

  expect(nativeDialogs, "no browser prompt, confirm or alert box").toEqual([]);
});

test("the text's own heading names the page once; a body without one is named by its title", async ({ page }) => {
  await openCheckout(page);
  const title = page.getByRole("heading", { level: 1 });
  await expect(title).toHaveCount(1);
  await expect(title).toHaveText("결제하기");
  await expect(page.locator("[data-docs-viewer]")).not.toContainText("결제하기");

  await page.goto(`/ko/docs/?guides=off&slug=${encodeURIComponent("capabilities/refund")}`);
  await expect(page.getByTestId("docs-reading-title")).toHaveText("환불하기", { timeout: 20_000 });
  await expect(title).toHaveCount(1);
  expect(await page.title()).toMatch(/^환불하기/);
});
