import { expect, test, type Page } from "@playwright/test";

import { emitNativeEvent } from "../desktop-rail-arrival-harness";
import { openUnknowns } from "../unknowns/unknowns-screen-harness";

/**
 * Command Q with a half-written answer on a screen the person has left: nothing on the screen in front
 * holds it, so only the app-wide question can. When Rust asks is proven in `app_shell/quit.rs`, and the
 * answers in `LeaveQuestion.test.tsx`.
 */
const quitMessages = (page: Page) => page.evaluate(() => (window as unknown as { __quitMessages: unknown[] }).__quitMessages);

test("a half-written answer is asked about on another screen, and stays when the person does", async ({ page }) => {
  test.setTimeout(60_000);
  await page.setViewportSize({ width: 1040, height: 720 });
  await openUnknowns(page, [{ slug: "capabilities/refund", line: 9, statement: "Does a refund reissue the invoice?", state: "question", paths: [] }]);
  await page.getByTestId("unknowns-answer").fill("Yes, as a credit note.");
  await expect.poll(() => quitMessages(page)).toEqual([true]);
  await page.getByTestId("app-nav-rail").getByRole("link", { name: "Map", exact: true }).click();
  await expect(page.getByTestId("unknowns")).toBeHidden();

  await emitNativeEvent(page, "quit-asked", null);
  const question = page.getByTestId("leave-question");
  await expect(question.getByRole("heading")).toHaveText("Quit Atlas?");
  await expect(question).toBeInViewport({ ratio: 1 });
  await expect(question.getByRole("button", { name: "Keep working" })).toBeFocused();
  expect(await quitMessages(page)).toEqual([true, "shown"]);
  await page.keyboard.press("Enter");
  await expect(question).toBeHidden();
  expect(await quitMessages(page)).toEqual([true, "shown", "stay"]);

  await page.goBack();
  await expect(page.getByTestId("unknowns-answer")).toHaveValue("Yes, as a credit note.");
  await emitNativeEvent(page, "quit-asked", null);
  await question.getByRole("button", { name: "Discard and quit" }).click();
  await expect.poll(() => quitMessages(page)).toEqual([true, "shown", "stay", "shown", "quit"]);
});
