import { expect, test, type Page } from "@playwright/test";

import type { Acts } from "../../src/shared/lib/atlas-client/call";

import { CACHE_ONLY, countedOf, diskOf, KEPT_ONLY, MUCH, openCleanUp, OTHERS } from "./computer-clean-up-fixture";
import { bridgeCalls, failOnConsoleNoise, sentTo } from "./work-status-bridge";

/** Clean up, a view of This computer: one press removes what is merged, then clears the build cache. */

failOnConsoleNoise();

/** Every ask of the two acts, in order. */
const ACTS: readonly (keyof Acts)[] = ["work_status_cleanup", "build_output_clear"];
const sent = async (page: Page) => (await bridgeCalls(page)).invoked
  .filter(({ command }) => (ACTS as readonly string[]).includes(command))
  .map(({ command, args }) => `${command} ${(JSON.parse(args) as { ask: string }).ask}`);

test("one press sends both acts once and in order, the rows say what went, and the next visit starts anew", async ({ page }) => {
  await openCleanUp(page, MUCH, { branches: ["fix/typo"] });
  const press = page.getByTestId("clean-up-press");
  await expect(page.getByTestId("computer-area-title")).toHaveText("104 GB can be cleared");
  expect(await sent(page)).toEqual([]);

  await press.click();
  const cleanUp = page.getByTestId("computer-clean-up");
  await expect(cleanUp).toHaveAttribute("data-state", "ended");
  await expect(page.getByTestId("computer-area-title")).toHaveText("105 GB freed");
  const rows = page.getByTestId("clean-up-row");
  await expect(rows).toHaveCount(5);
  await expect(page.locator('[data-testid="clean-up-row"][data-gone]')).toHaveCount(5);
  await expect(page.getByTestId("clean-up-says"), "the pressed button is gone, and the keyboard goes on from its place").toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("clean-up-put-back")).toBeFocused();
  await expect(page.getByTestId("clean-up-named"), "the card of the press stays as what was done").toHaveCount(6);
  await expect(page.locator('[data-testid="clean-up-named"][data-gone]')).toHaveCount(6);
  const order = await sent(page);
  expect(order).toEqual(["work_status_cleanup offer", "work_status_cleanup press", "build_output_clear offer", "build_output_clear press"]);

  await page.getByRole("tab", { name: "Ports" }).click();
  await expect(cleanUp).toHaveCount(0);
  await page.getByRole("tab", { name: "Clean up" }).click();
  await expect(cleanUp).not.toHaveAttribute("data-state", "ended");
  await expect(page.locator('[data-testid="clean-up-row"][data-gone]')).toHaveCount(0);
  await expect(page.getByTestId("clean-up-put-back")).toBeVisible();
});

test("a stop while a worktree goes ends the whole press after it, and what it left can go on", async ({ page }) => {
  await openCleanUp(page, MUCH, { branches: ["fix/typo"], cleanUp: { stepMs: 1500 } });
  await page.getByTestId("clean-up-press").click();
  await page.locator('[data-testid="clean-up-row"][data-says="removing"]').waitFor();
  await page.getByTestId("clean-up-stop").click();
  await expect(page.getByTestId("computer-area-title")).toHaveText("Stopping");
  await expect(page.getByTestId("computer-clean-up")).toHaveAttribute("data-state", "ended");
  await expect(page.getByTestId("computer-area-title")).toHaveText("Stopped");
  await expect(page.locator('[data-testid="clean-up-row"][data-gone]'), "the one under way is finished whole").toHaveCount(1);
  await expect(page.locator('[data-testid="clean-up-row"][data-says="notYet"]')).toHaveCount(4);
  await expect(page.getByTestId("clean-up-again")).toBeVisible();
  await expect(page.getByTestId("clean-up-put-back")).toBeVisible();
  expect(await sent(page)).toEqual(["work_status_cleanup offer", "work_status_cleanup press"]);
});

test("the press takes the build cache of other repositories only once they were measured, and one refused hides no other", async ({ page }) => {
  await openCleanUp(page, CACHE_ONLY, { cleanUp: { others: [{ ...OTHERS[0]!, isRefused: true }, ...OTHERS.slice(1)] } });
  const does = page.getByTestId("clean-up-does");
  await expect(page.getByTestId("clean-up-other")).toHaveCount(4);
  await expect(does).not.toContainText("shop-api");
  await page.getByTestId("clean-up-measure").click();
  await expect(does).toContainText("shop-api41 GB");
  await expect(does).toContainText("atlas-site18 GB");
  await expect(does).not.toContainText("field-app");
  await expect(page.getByTestId("computer-area-title")).toHaveText("130 GB can be cleared");

  await page.getByTestId("clean-up-press").click();
  await expect(page.getByTestId("computer-clean-up")).toHaveAttribute("data-state", "ended");
  const cleared = (await sentTo(page, "build_output_clear")) as { ask: string; input?: { repositoryPath: string; step: string } }[];
  expect(cleared.filter(({ ask }) => ask === "offer").map(({ input }) => input!.repositoryPath).slice(1)).toEqual(OTHERS.slice(0, 2).map(({ path }) => path));
  await expect(page.locator('[data-testid="clean-up-other"][data-says="failed"]')).toHaveAttribute("data-path", OTHERS[0]!.path);
  await expect(page.locator('[data-testid="clean-up-other"][data-gone]')).toHaveAttribute("data-path", OTHERS[1]!.path);
  await expect(page.getByTestId("clean-up-again")).toHaveText("Try 41 GB again");
  expect((await sent(page)).filter((ask) => ask.startsWith("work_status_cleanup"))).toEqual([]);
});

test("an arrow never sets the rule that clears by itself, and one picked is kept and can be switched off", async ({ page }) => {
  await openCleanUp(page, MUCH);
  const rule = page.getByTestId("monitor-disk-rule");
  await rule.getByRole("radio", { name: "Off" }).focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(rule.getByRole("radio", { name: "200 GB" })).toBeFocused();
  await expect(rule).toHaveAttribute("data-keeps-free", "off");
  await page.keyboard.press("Enter");
  await expect(rule).toHaveAttribute("data-keeps-free", "gb200");
  const views = page.getByTestId("computer-views").getByRole("tab");
  await views.first().click();
  await expect(rule).toHaveCount(0);
  await views.last().click();
  await expect(rule.getByRole("radio", { name: "200 GB" })).toBeChecked();
  await rule.getByRole("radio", { name: "200 GB" }).press("Home");
  await page.keyboard.press("Space");
  await expect(rule).toHaveAttribute("data-keeps-free", "off");
  await expect(rule.getByRole("radio", { name: "Off" })).toBeFocused();
  const asked = (await sentTo(page, "build_output_rule_set")) as { ask: string; input?: { amount: string | null } }[];
  expect(asked.filter(({ ask }) => ask === "offer").map(({ input }) => input?.amount)).toEqual(["gb200", null]);
});

test("each bar grows as its folder is counted, while the names and the rule stand still", async ({ page }) => {
  await openCleanUp(page, KEPT_ONLY, { isRead: false });
  const rows = page.getByTestId("clean-up-kept");
  await expect(rows).toHaveCount(KEPT_ONLY.length);
  await expect(page.getByTestId("clean-up-bar")).toHaveCount(0);
  const answer = (next: unknown) => page.evaluate((disk) => (window as unknown as { __workStatusBuildOutput: (next: unknown) => void }).__workStatusBuildOutput(disk), next);
  const placesOf = () => page.evaluate(() => {
    const placeOf = (of: Element) => { const { left, top } = of.getBoundingClientRect(); return [Math.round(left), Math.round(top)]; };
    return [...document.querySelectorAll('[data-testid="clean-up-kept"]')].map((row) => [(row as HTMLElement).dataset.worktree, ...placeOf(row.children[1]!)]);
  });
  const before = await placesOf();
  const longest = () => page.locator('[data-worktree="feat-search"] [data-testid="clean-up-bar"] > span').first().evaluate((bar) => bar.getBoundingClientRect().width);

  await answer(countedOf(KEPT_ONLY, 0.4));
  await expect(page.locator('[data-worktree="feat-search"] [data-testid="clean-up-bar"]')).toBeVisible();
  await expect(rows.filter({ hasText: "GB" }), "no amount while a bar still grows").toHaveCount(0);
  await expect.poll(longest).toBeGreaterThan(20);
  const first = await longest();
  await answer(countedOf(KEPT_ONLY, 1));
  await expect.poll(longest).toBeGreaterThan(first);
  await expect(page.locator('[data-worktree="feat-search"]')).toContainText("47 GB");
  expect(await placesOf()).toEqual(before);

  await answer(diskOf(KEPT_ONLY));
  await expect(page.getByTestId("computer-clean-up")).toHaveAttribute("data-state", "nothing");
});

test("where the plan moves no row the counted list stays, and only its words change", async ({ page }) => {
  const alike = KEPT_ONLY.slice(0, 1);
  await openCleanUp(page, alike, { isRead: false });
  const row = page.getByTestId("clean-up-kept");
  await expect(row).toHaveCount(1);
  await row.evaluate((element) => { (element as HTMLElement & { stood?: boolean }).stood = true; });
  await page.evaluate((disk) => (window as unknown as { __workStatusBuildOutput: (next: unknown) => void }).__workStatusBuildOutput(disk), diskOf(alike));
  await expect(page.getByTestId("computer-clean-up")).toHaveAttribute("data-state", "nothing");
  expect(await row.evaluate((element) => (element as HTMLElement & { stood?: boolean }).stood)).toBe(true);
});

test("a press on Clean up leaves the list it stands in, also where the plan moved no row", async ({ page }) => {
  const alike = KEPT_ONLY.slice(0, 1);
  await openCleanUp(page, alike, { isRead: false, cleanUp: { others: OTHERS } });
  await page.evaluate((disk) => (window as unknown as { __workStatusBuildOutput: (next: unknown) => void }).__workStatusBuildOutput(disk), diskOf(alike));
  await page.getByTestId("clean-up-measure").click();
  const row = page.getByTestId("clean-up-kept");
  await row.evaluate((element) => { (element as HTMLElement & { stood?: boolean }).stood = true; });
  await page.getByTestId("clean-up-press").click();
  await expect(page.getByTestId("computer-clean-up")).toHaveAttribute("data-state", "ended");
  expect(await row.evaluate((element) => (element as HTMLElement & { stood?: boolean }).stood)).toBe(true);
});

for (const reducedMotion of ["no-preference", "reduce"] as const) {
  test(`the plan takes the counted list's place with no row travelling and nothing gone from sight, motion ${reducedMotion}`, async ({ page }) => {
    await page.emulateMedia({ reducedMotion });
    await openCleanUp(page, MUCH, { isRead: false });
    await expect(page.getByTestId("clean-up-kept").first()).toBeVisible();
    const seen = page.evaluate(() => new Promise<{ moved: string[]; faintest: number; ruleFaintest: number; whyFaintest: number; shortest: number | null }>((resolve) => {
      const moved = new Set<string>();
      let [faintest, ruleFaintest, whyFaintest, quietFrames] = [1, 1, 1, 0];
      let shortest: number | null = null;
      const seenAt = (part: Element | null | undefined) => {
        let opacity = part ? 1 : 0;
        for (let at = part; at; at = at.parentElement) opacity *= Number(getComputedStyle(at).opacity);
        return opacity;
      };
      const tick = () => {
        for (const row of document.querySelectorAll<HTMLElement>("[data-worktree]")) {
          const { transform } = getComputedStyle(row);
          if (transform !== "none" && !new DOMMatrix(transform).isIdentity) moved.add(row.dataset.worktree!);
        }
        const going = document.querySelector('[data-testid="clean-up-row"]');
        const opacity = seenAt((going ?? document.querySelector('[data-testid="clean-up-kept"]'))?.closest("ul"));
        // Why a row goes stood in the counted list already.
        const why = [...document.querySelectorAll('[data-worktree="feat-checkout"] span')].find((part) => part.childElementCount === 0 && part.textContent!.startsWith("Merged"));
        if (going) whyFaintest = Math.min(whyFaintest, seenAt(why));
        // How far the longest bar had grown as the plan came.
        if (going === null) shortest = Math.max(...[...document.querySelectorAll('[data-testid="clean-up-bar"] > span')].map((bar) => bar.getBoundingClientRect().width));
        faintest = Math.min(faintest, opacity);
        ruleFaintest = Math.min(ruleFaintest, seenAt(document.querySelector('[data-testid="monitor-disk-rule"]')));
        quietFrames = going && opacity === 1 ? quietFrames + 1 : 0;
        if (quietFrames > 20) resolve({ moved: [...moved], faintest, ruleFaintest, whyFaintest, shortest });
        else requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }));
    await page.evaluate((disk) => (window as unknown as { __workStatusBuildOutput: (next: unknown) => void }).__workStatusBuildOutput(disk), diskOf(MUCH));
    const { moved, faintest, ruleFaintest, whyFaintest, shortest } = await seen;
    expect(moved).toEqual([]);
    expect(faintest).toBeGreaterThanOrEqual(0.3);
    expect(whyFaintest, "a reason that stood went from sight").toBeGreaterThanOrEqual(0.3);
    expect(ruleFaintest, "the card of the rule went from sight").toBe(1);
    if (reducedMotion === "reduce") return;
    const final = await page.getByTestId("clean-up-bar").evaluateAll((bars) => Math.max(...bars.map((bar) => bar.firstElementChild!.getBoundingClientRect().width)));
    expect(Math.abs(final - shortest!), "the bars were still on their way").toBeLessThan(final * 0.05);
  });
}
