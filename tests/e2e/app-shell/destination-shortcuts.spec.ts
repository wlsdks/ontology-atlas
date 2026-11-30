import { expect, test } from "@playwright/test";
import { installDesktopRailRuntime, mountDesktopVault } from "../desktop-rail-arrival-harness";
import { waitFrames } from "../settle";

/*
 * Which key reaches which destination, the retired letters, the leader's expiry and the typing and
 * blocking-surface conditions are proven in `src/shared/lib/keyboard/use-destination-shortcuts.test.ts`.
 * Only real key events through the hydrated shell, with a real modal on top, are proven here.
 */

async function go(page: import("@playwright/test").Page, key: string) {
  // The listener is installed by the hydrated shell; the shell marks `<html>` once it is.
  await expect(page.locator("html")).toHaveAttribute("data-destination-shortcuts", "live");
  await page.keyboard.press("g");
  await page.keyboard.press(key);
}

test("a destination shortcut waits while the shortcuts sheet is open and goes once it closes", async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await installDesktopRailRuntime(page);
  await mountDesktopVault(page, "ko");
  await page.goto("/ko/topology/?guides=off");
  const visibleModal = page.locator('[aria-modal="true"]:visible').first();
  if (await visibleModal.isVisible().catch(() => false)) {
    await page.keyboard.press("Escape");
    await expect(visibleModal).toBeHidden();
  }
  // `?` does not fire while an INDEX input has focus, so focus the content root first.
  await expect(page.getByTestId("topology-shortcuts-help-button")).toBeVisible();
  const main = page.locator("main").first();
  await main.focus();
  await expect(main).toBeFocused();

  await page.keyboard.press("?");
  const sheet = page.locator('[aria-modal="true"]:visible').first();
  await expect(sheet, "the shortcuts sheet did not open").toBeVisible();
  const before = page.url();
  await go(page, "p");
  // An absence: thirty drawn frames of opportunity for the navigation to happen.
  await waitFrames(page, 30);
  expect(page.url(), "the screen behind changed while a modal was open").toBe(before);

  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();
  await go(page, "p");
  await expect(page).toHaveURL(/\/ko\/projects\/?($|\?)/);
});
