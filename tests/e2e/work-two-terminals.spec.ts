import { expect, test, type Page } from "@playwright/test";

import { FIVE, monitorWorld, withSample } from "./monitor-sessions-fixture";
import { ONLY_THIS_SIDE, PUT_BESIDE, TO_SIDE } from "./system-keys";
import { inAtlas, taskOf, workRowOf } from "./work-screen-fixture";
import { bridgeCalls, failOnConsoleNoise, openWorkStatus } from "./work-status-bridge";

/** Two terminals of Work side by side: where a typed letter goes, and that neither terminal is drawn anew on the way. */

const QUESTION = "Should the export keep the old column order, or follow the order of the table on the screen?";
const [WORKS, ASKS, THIRD] = withSample(FIVE.slice(0, 3).map(inAtlas), 502, { state: "waitingAnswer", question: QUESTION, subagents: [] }) as [typeof FIVE[0], typeof FIVE[0], typeof FIVE[0]];
const terminalOf = (sample: typeof WORKS) => `terminal-${sample!.pid}`;

async function openWithThree(page: Page) {
  const nowMs = Date.now();
  const world = monitorWorld(nowMs, [WORKS!, ASKS!, THIRD!]);
  await openWorkStatus(page, world.rows, world.activity, { system: "macos", width: 1728, height: 1000, sessions: world.sessions, tasks: [WORKS, ASKS, THIRD].map((sample) => taskOf(nowMs, sample!)) });
  await workRowOf(page, WORKS!.name).getByRole("button").first().click();
  await expect.poll(() => typingIn(page)).toBe("first");
}

const sides = (page: Page) => page.getByTestId("work-sides");
const heads = (page: Page) => page.getByTestId("work-side-head");
/** Which side the focus is in, by where it stands on the screen. */
const typingIn = (page: Page) =>
  page.evaluate(() => {
    const at = (pane: Element | null | undefined) => pane?.getBoundingClientRect();
    const own = document.activeElement?.closest("[data-work-side]");
    if (!own) return null;
    const first = [...document.querySelectorAll("[data-work-side]:not([inert])")].sort((a, b) => at(a)!.x - at(b)!.x || at(a)!.y - at(b)!.y)[0];
    return own === first ? "first" : "second";
  });
const typed = async (page: Page) => (await bridgeCalls(page)).typed.map(({ id, text }) => `${id} ${text}`);
const attached = async (page: Page) => (await bridgeCalls(page)).invoked.filter(({ command }) => command === "terminal_attach").length;

test.describe("Two terminals in Work", () => {
  failOnConsoleNoise();
  test.use({ contextOptions: { reducedMotion: "no-preference" } });

  test("the one put beside takes no letter until the person goes over to it, by a key or a press", async ({ page }) => {
    await openWithThree(page);
    await workRowOf(page, ASKS!.name).hover();
    await workRowOf(page, ASKS!.name).getByTestId("work-row-put").click();
    await page.keyboard.type("a");
    await expect(heads(page)).toHaveCount(2);
    await expect(sides(page)).toHaveAttribute("data-form", "beside");
    await page.keyboard.press(TO_SIDE("Right"));
    await expect.poll(() => typingIn(page)).toBe("second");
    await page.keyboard.press(TO_SIDE("Left"));
    await page.keyboard.type("b");
    await expect.poll(() => typed(page)).toEqual([`${terminalOf(WORKS)} a`, `${terminalOf(WORKS)} b`]);

    await workRowOf(page, THIRD!.name).hover();
    await workRowOf(page, THIRD!.name).getByTestId("work-row-put").last().click();
    await expect(heads(page).last()).toContainText(THIRD!.name);
    const right = (await heads(page).last().boundingBox())!;
    await page.mouse.click(right.x + 200, 700);
    await page.keyboard.type("c");
    await expect.poll(async () => (await typed(page)).at(-1)).toBe(`${terminalOf(THIRD)} c`);
    await page.keyboard.press(ONLY_THIS_SIDE);
    await expect(heads(page)).toHaveCount(0);
    await page.keyboard.type("d");
    await expect.poll(async () => (await typed(page)).at(-1)).toBe(`${terminalOf(THIRD)} d`);
  });

  test("a swap and a narrower window keep both terminals, and the two are there again after another screen and after a restart", async ({ page }) => {
    await openWithThree(page);
    await page.keyboard.press(PUT_BESIDE);
    await page.getByTestId("work-split-choice").filter({ hasText: THIRD!.name }).focus();
    await page.keyboard.press("Enter");
    await expect(heads(page).last()).toContainText(THIRD!.name);
    const before = await attached(page);
    await page.keyboard.press(PUT_BESIDE);
    await page.getByTestId("work-split-choice").last().click();
    await expect(heads(page).first()).toContainText(THIRD!.name);
    await expect.poll(() => typingIn(page)).toBe("second");
    await page.setViewportSize({ width: 1040, height: 720 });
    await expect(sides(page)).toHaveAttribute("data-form", "stacked");
    await page.keyboard.press(TO_SIDE("Up"));
    await expect.poll(() => typingIn(page)).toBe("first");
    await page.setViewportSize({ width: 1728, height: 1000 });
    await expect(sides(page)).toHaveAttribute("data-form", "beside");
    expect(await attached(page), "no terminal was taken down on the way").toBe(before);

    const stands = async () => {
      await expect(heads(page)).toHaveCount(2);
      await expect(heads(page).first()).toContainText(THIRD!.name);
      await expect(heads(page).first()).toHaveAttribute("data-open", "true");
      await expect(heads(page).last()).toContainText(WORKS!.name);
    };
    await stands();
    const address = new URL(page.url());
    await page.getByRole("navigation").getByRole("link").first().click();
    await expect(sides(page)).toHaveCount(0);
    await page.goBack();
    await stands();
    await page.goto(address.pathname);
    await stands();
  });
});
