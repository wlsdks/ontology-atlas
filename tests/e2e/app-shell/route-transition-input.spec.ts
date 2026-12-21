import { expect, test } from "@playwright/test";

import { AN_AGENT_INSTALLED, installDesktopRailRuntime, NATIVE_LATENCY_MS } from "../desktop-rail-arrival-harness";
import { waitForAnimationsDone, waitFrames } from "../settle";

/**
 * While a route change crossfades, the leaving pane takes no press, so one lands on `html`. Presses
 * are timed from the door's first box (`library-open-vault`), not the click, so they scale to the
 * machine.
 */

/** One frame at 30fps, the unit this repository's motion proofs already sample in. */
const FRAME = 1000 / 30;

/**
 * How long after the arriving door is laid out a press must land: the crossfade's own
 * budget plus four frames of compositor slack.
 *
 * Four rather than one because the hold ends on a frame boundary and the click has to
 * cross the CDP hop. The number is bounded on both sides by measurement: it must exceed
 * the 192-206 ms the fixed build actually takes, and it must stay well under the 430 ms
 * the defect took, or the case stops failing on the thing it is about.
 */
const AFTER_LAYOUT_SLACK_FRAMES = 4;

/** The second press, to show the first was not a one-frame coincidence. */
const SECOND_PRESS_GAP_MS = 100;

test.use({ viewport: { width: 1512, height: 901 } });

/**
 * Arms an in-page watcher **before** the navigation, so the first frame is not missed, and
 * reports when the door was laid out, when it became hit-testable, and when the transition
 * let go.
 */
const WATCH = `(() => {
  const state = { t0: performance.now(), layout: null, hittable: null, holdEnd: null, sawHold: false };
  window.__arrival = state;
  const door = () => document.querySelector('[data-testid="library-open-vault"]');
  const tick = () => {
    const now = Math.round(performance.now() - state.t0);
    const node = door();
    if (node) {
      const rect = node.getBoundingClientRect();
      if (state.layout === null && rect.width > 0 && rect.height > 0) state.layout = now;
      if (state.hittable === null && rect.width > 0) {
        const owner = document.elementFromPoint(
          Math.round(rect.x + rect.width / 2),
          Math.round(rect.y + rect.height / 2),
        );
        if (owner && owner.closest('[data-testid="library-open-vault"]')) state.hittable = now;
      }
    }
    const holding = document.documentElement.classList.contains('route-crossfade');
    if (holding) state.sawHold = true;
    else if (state.sawHold && state.holdEnd === null) state.holdEnd = now;
    if (now < 3000) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
})()`;

test("after crossing from the rail to the library, the arriving door accepts a press within one crossfade", async ({ page }) => {
  // The folder dialog is cancelled: the door has to stay on screen for the second press to be aimed at it.
  // With an agent installed the Agents tile opens the board this walk goes to; without one it opens Agent setup.
  await installDesktopRailRuntime(page, {}, AN_AGENT_INSTALLED, { latency: NATIVE_LATENCY_MS, vaultPick: null });

  // Every press is logged with its own timestamp, so the assertion reads the element the
  // click actually reached rather than trusting a locator's own retry.
  await page.addInitScript(() => {
    const log: { at: number; on: string }[] = [];
    (window as unknown as { __presses: typeof log }).__presses = log;
    addEventListener(
      "click",
      (event) => {
        const target = event.target as Element | null;
        log.push({
          at: Math.round(performance.now()),
          on: target?.closest("[data-testid]")?.getAttribute("data-testid") ?? target?.tagName ?? "none",
        });
      },
      { capture: true },
    );
  });

  await page.goto("/en/library/?guides=off", { waitUntil: "networkidle" });
  const rail = page.getByTestId("app-nav-rail");
  await rail.waitFor({ timeout: 30_000 });

  // The door's coordinates on the settled screen; the arriving screen puts it in the same
  // place, and a fixed point is what a person's hand does.
  const door = page.getByTestId("library-open-vault");
  await expect(door).toBeVisible({ timeout: 25_000 });
  const box = await door.boundingBox();
  expect(box, "the library folder door was not found").not.toBeNull();
  const aim = { x: Math.round(box!.x + box!.width / 2), y: Math.round(box!.y + box!.height / 2) };

  // Leave the Library and come back, pressing without waiting for anything to be actionable.
  await rail.getByRole("link", { name: "Running" }).click();
  await expect(page.getByTestId("agents-working")).toBeVisible({ timeout: 25_000 });
  // The crossfade out of the Library is over before the watcher is armed for the way back.
  await waitForAnimationsDone(page.locator("html"));
  await page.evaluate(() => {
    (window as unknown as { __presses: { at: number; on: string }[] }).__presses.length = 0;
  });
  await page.evaluate(WATCH);
  await rail.getByTestId("app-nav-rail-item-library").click({ noWaitAfter: true });

  // Wait, in the page, for the arriving door to be laid out — then for the crossfade's own
  // budget on top of it. `page.waitForFunction` polls on animation frames.
  await page.waitForFunction(
    () => (window as unknown as { __arrival: { layout: number | null } }).__arrival.layout !== null,
    undefined,
    { timeout: 25_000, polling: "raf" },
  );
  const budget = await page.evaluate(() => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--motion-base").trim();
    const seconds = /^([\d.]+)s$/.exec(raw);
    if (seconds) return Number(seconds[1]) * 1000;
    const milliseconds = /^([\d.]+)ms$/.exec(raw);
    return milliseconds ? Number(milliseconds[1]) : Number.NaN;
  });
  expect(budget, "could not read --motion-base").toBeGreaterThan(0);

  const waitFor = Math.round(budget + AFTER_LAYOUT_SLACK_FRAMES * FRAME);
  // The wait reads the door's layout time **in the page**, so the budget is counted from
  // the frame the arriving screen was laid out on rather than from a round trip later.
  await page.waitForFunction(
    (until) => {
      const arrival = (window as unknown as { __arrival: { t0: number; layout: number } }).__arrival;
      return performance.now() - arrival.t0 >= arrival.layout + until;
    },
    waitFor,
    { timeout: 25_000, polling: "raf" },
  );

  await page.mouse.click(aim.x, aim.y);
  // The app covers the screen while its folder dialog is open; the cancelled answer lifts it, and only then is the door there to press again.
  await expect(page.getByTestId("vault-route-identity-pending")).toHaveCount(0);
  await expect(door).toBeVisible();
  // measurement window: the second press lands a fixed gap after the first, which is what it proves.
  await page.waitForTimeout(SECOND_PRESS_GAP_MS);
  await page.mouse.click(aim.x, aim.y);
  // The press is logged synchronously; one more painted frame lets the watcher record its state.
  await waitFrames(page, 2);

  const arrival = await page.evaluate(
    () =>
      (
        window as unknown as {
          __arrival: { layout: number; hittable: number | null; holdEnd: number | null };
        }
      ).__arrival,
  );
  const presses = await page.evaluate(
    () => (window as unknown as { __presses: { at: number; on: string }[] }).__presses,
  );

  /*
   * Measurements, not assertions. They say what machine this run happened on, so a future
   * failure can be read as "the hold regressed" or "this runner got slower" without
   * guessing. Locally: layout 49-52 ms after the click, hit-testable 192-206 ms after that.
   */
  console.log(
    `[arrival] door laid out at +${arrival.layout}ms · hit-testable at ` +
      `+${arrival.hittable ?? "?"}ms (${arrival.hittable === null ? "?" : arrival.hittable - arrival.layout}ms ` +
      `after layout) · hold released at +${arrival.holdEnd ?? "?"}ms · budget ${waitFor}ms · ` +
      `presses ${JSON.stringify(presses)}`,
  );

  // The rail tile's own click is the first entry; the two aimed presses are the last two.
  const aimed = presses.slice(-2);
  expect(aimed, "the two aimed presses were not recorded").toHaveLength(2);
  for (const [index, press] of aimed.entries()) {
    expect(
      press.on,
      `A press ${waitFor + index * SECOND_PRESS_GAP_MS}ms after the door was placed did not reach it: ` +
        `door placed +${arrival.layout}ms · hittable +${arrival.hittable ?? "?"}ms · ` +
        `transition released +${arrival.holdEnd ?? "?"}ms · log ${JSON.stringify(presses)}`,
    ).toBe("library-open-vault");
  }
});

/**
 * The pane's two fades are the whole crossfade: each one's authored time is read off the animation,
 * so no clock decides this and nothing here jitters with the machine.
 */
test("the two fades of a route change together take the declared crossfade", async ({ page }) => {
  // With an agent installed the Agents tile opens the board this walk goes to; without one it opens Agent setup.
  await installDesktopRailRuntime(page, {}, AN_AGENT_INSTALLED);
  await page.addInitScript(() => {
    const seen: { name: string; duration: number }[] = [];
    (window as unknown as { __fades: typeof seen }).__fades = seen;
    addEventListener("animationstart", (event) => {
      const pane = event.target as Element;
      if (!pane.matches("[data-app-shell-pane-frame]")) return;
      for (const animation of pane.getAnimations()) {
        const timing = animation.effect!.getTiming();
        seen.push({ name: event.animationName, duration: (timing.delay ?? 0) + Number(timing.duration) });
      }
    }, { capture: true });
  });
  await page.goto("/en/library/?guides=off", { waitUntil: "networkidle" });
  const rail = page.getByTestId("app-nav-rail");
  await rail.waitFor({ timeout: 30_000 });

  await rail.getByRole("link", { name: "Running" }).click({ noWaitAfter: true });
  await expect(page).toHaveURL(/\/work-status\//);
  await expect(page.locator("html.route-crossfade")).toHaveCount(0);

  const fades = await page.evaluate(() => (window as unknown as { __fades: { name: string; duration: number }[] }).__fades);
  const declared = await page.evaluate(() => {
    const raw = getComputedStyle(document.documentElement).getPropertyValue("--motion-base").trim();
    return raw.endsWith("ms") ? Number.parseFloat(raw) : Number.parseFloat(raw) * 1000;
  });
  expect(declared, "could not read --motion-base").toBeGreaterThan(0);
  expect(fades.map((fade) => fade.name)).toEqual(["routePaneLeave", "routePaneArrive"]);
  expect(fades.reduce((sum, fade) => sum + fade.duration, 0), JSON.stringify(fades)).toBeCloseTo(declared, 0);
});
