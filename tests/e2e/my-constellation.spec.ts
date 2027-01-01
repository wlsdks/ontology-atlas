import { expect, test, type Locator, type Page } from "@playwright/test";

import type { DaysSoFar, WorkYear } from "../../src/shared/contract/agent-harness";
import type { AnswerOf } from "../helpers/fake-operations";
import { installDesktopRailRuntime, mountDesktopVault } from "./desktop-rail-arrival-harness";
import { answerCommits, identityWhere } from "./git/commit-answers";
import { installGitBridge } from "./git/git-bridge";
import { answerRepository, changesWith } from "./git/repository-answers";
import { fakeOperations } from "./fake-operations";
import { TODAY, WORK_YEARS } from "./work-year-fixture";

/** Opens the screen from its tile, with the year read `answer` gives; returns how often it was asked. */
async function openMyConstellation(page: Page, answer: () => AnswerOf<"agent_work_year"> | Promise<WorkYear>, soFar: () => DaysSoFar | null = () => null): Promise<() => number> {
  let asked = 0;
  await page.clock.setFixedTime(`${TODAY}T12:00:00`);
  await installDesktopRailRuntime(page);
  await fakeOperations(page, { agent_work_year: () => ((asked += 1), answer()), agent_work_year_so_far: soFar });
  await mountDesktopVault(page);
  await page.getByTestId("app-nav-rail-item-myConstellation").click();
  await expect(page.getByTestId("my-constellation-page")).toBeVisible();
  return () => asked;
}

const shownDay = (page: Page) => page.getByTestId("day-words");

test("shows the days and all six abilities, and a pointed row marks its corner", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.full);
  await expect(page.getByRole("heading", { level: 2, name: /^\d+ days with agents$/ })).toBeVisible();
  await expect(page.getByTestId("ability-rows").locator("tbody tr")).toHaveCount(6);
  await expect(page.getByTestId("my-constellation-missing")).toHaveCount(0);
  await expect(page.getByTestId("my-constellation-counted")).toContainText(/from July \d+ to December 28/);
  await page.getByTestId("ability-rows").locator('[data-ability="reaching"]').hover();
  await expect(page.getByTestId("ability-shape").locator("[data-marked]")).toHaveAttribute("data-ability", "reaching");
  await page.getByTestId("ability-shape").locator('[data-ability="teaching"] text').first().hover();
  await expect(page.getByTestId("ability-rows").locator("[data-marked]")).toHaveAttribute("data-ability", "teaching");
});

test("the grid is one Tab stop at today, and the keys walk its days", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.full);
  const grid = page.getByRole("grid");
  await expect(grid.locator('[tabindex="0"]')).toHaveCount(1);
  const today = grid.getByRole("gridcell", { name: /December 28/ });
  await today.focus();
  await expect(shownDay(page)).toContainText("December 28");
  await page.keyboard.press("ArrowUp");
  await expect(shownDay(page)).toContainText("December 27");
  await page.keyboard.press("ArrowLeft");
  await expect(shownDay(page)).toContainText("December 20");
  await page.keyboard.press("Home");
  await expect(shownDay(page)).toContainText("No record");
  await expect(grid.locator('[data-day="0"]')).toBeFocused();
  await page.keyboard.press("End");
  await expect(today).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByRole("button", { name: "Moru, at rest" })).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(page.getByTestId("ability-rows").locator("tbody tr").first()).toBeFocused();
});

const withMotion = (page: Page) => page.emulateMedia({ reducedMotion: "no-preference" });
/** The middle of an element across the window. */
const middleX = async (part: Locator) => {
  const box = (await part.boundingBox())!;
  return box.x + box.width / 2;
};
const moru = (page: Page) => page.getByTestId("moru-on-ledge").locator("> [aria-hidden]");
/** How far he stands from the middle of `day`. */
const farFrom = async (page: Page, day: Locator) => Math.abs((await middleX(moru(page))) - (await middleX(day)));

test("Moru goes to the week of a day a person points at, his words name its agents, and he goes home after", async ({ page }) => {
  await withMotion(page);
  await openMyConstellation(page, () => WORK_YEARS.full);
  await expect(page.getByTestId("day-grid")).not.toHaveAttribute("data-arriving", "true");
  const day = page.locator('[data-date="2026-09-10"]');
  const today = page.locator(`[data-date="${TODAY}"]`);
  await expect.poll(() => farFrom(page, today)).toBeLessThan(20);
  await day.hover();
  await expect(shownDay(page)).toContainText("September 10");
  await expect(shownDay(page)).toContainText("Claude");
  await expect.poll(() => farFrom(page, day)).toBeLessThan(2);
  const words = (await shownDay(page).boundingBox())!;
  expect(words.x + words.width).toBeLessThan((await middleX(moru(page))) - 30);
  await page.mouse.move(5, 5);
  await expect(shownDay(page)).toHaveCount(0);
  await expect.poll(() => farFrom(page, today)).toBeLessThan(20);
});

test("the days light up from today back while they are read, nothing moves for them, and any key ends it", async ({ page }) => {
  await withMotion(page);
  const { days } = WORK_YEARS.full;
  let answer = (_: WorkYear) => {};
  let soFar: DaysSoFar | null = null;
  await openMyConstellation(page, () => new Promise<WorkYear>((resolve) => (answer = resolve)), () => soFar);
  const grid = page.getByTestId("day-grid");
  const reading = page.getByTestId("my-constellation-reading");
  const lit = grid.locator('[data-step]:not([data-step="0"])');
  await expect(reading.getByRole("heading").first()).toHaveText(/^Days with agents/);
  await expect(lit).toHaveCount(0);
  const today = page.locator(`[data-date="${TODAY}"]`);
  const heading = page.getByRole("heading", { name: "My abilities" });
  const places = async () => [await grid.boundingBox(), await heading.boundingBox(), await moru(page).boundingBox()];
  const before = await places();

  const newest = days.slice(-40);
  soFar = { lastDate: TODAY, days: newest, areAllKnown: false };
  await expect(lit).toHaveCount(newest.length);
  await expect(reading.getByRole("heading").first(), "no number before every day is known").toHaveText(/^Days with agents/);
  const delays = await lit.evaluateAll((cells) => cells.map((cell) => [Number((cell as HTMLElement).dataset.day), parseFloat(getComputedStyle(cell).transitionDelay)] as const));
  expect([...delays].sort(([a], [b]) => b - a).map(([, delay]) => delay)).toEqual(delays.map(([, delay]) => delay).sort((a, b) => a - b));

  soFar = { lastDate: TODAY, days, areAllKnown: true };
  await expect(reading.getByRole("heading").first()).toHaveText(new RegExp(`^${days.length} days with agents`));
  await expect(page.getByTestId("ability-rows")).toHaveCount(0);
  expect(await places()).toEqual(before);

  answer(WORK_YEARS.full);
  await expect(page.getByTestId("ability-rows")).toBeVisible();
  await expect(grid).toHaveAttribute("data-arriving", "true");
  expect(await places()).toEqual(before);
  await page.keyboard.press("Shift");
  await expect(grid).not.toHaveAttribute("data-arriving", "true");
  expect(await farFrom(page, today)).toBeLessThan(20);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("app-nav-rail-item-myConstellation").click();
  await expect(grid).toBeVisible();
  await expect(grid).not.toHaveAttribute("data-arriving", "true");
});

test("with reduced motion he stands at the week at once", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.full);
  await expect(page.getByTestId("day-grid")).toBeVisible();
  const day = page.locator('[data-date="2026-08-05"]');
  await day.focus();
  await expect(shownDay(page)).toContainText("August 5");
  expect(await farFrom(page, day)).toBeLessThan(2);
  await page.getByTestId("ability-rows").locator("tbody tr").first().focus();
  await expect.poll(() => farFrom(page, page.locator(`[data-date="${TODAY}"]`))).toBeLessThan(20);
});

test("a pressed agent leaves its own days bright, and a second press all of them", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.full);
  const codex = page.getByRole("button", { name: /^Codex/, description: "Show only days with Codex" });
  const lit = page.locator('[role="gridcell"]:not([data-step="0"]):not(.opacity-28)');
  const all = await lit.count();
  await codex.click();
  await expect(codex).toHaveAttribute("aria-pressed", "true");
  await expect(lit).toHaveCount(Number((await codex.textContent())!.replace(/\D/g, "")));
  await codex.click();
  await expect(lit).toHaveCount(all);
});

test("says what is missing, and draws no ability it cannot tell", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.gitOnly);
  await expect(page.getByTestId("ability-rows").locator("tbody tr")).toHaveCount(3);
  await page.getByTestId("my-constellation-missing").getByRole("link", { name: "Open Improve" }).click();
  await expect(page).toHaveURL(/\/architecture\/?\?view=improve/);
});

test("a first week has its days and says when abilities appear", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.sparse);
  await expect(page.getByRole("heading", { name: "2 days with agents" })).toBeVisible();
  await expect(page.getByTestId("abilities-not-yet")).toBeVisible();
  await expect(page.getByTestId("agent-names")).toHaveCount(0);
  await expect(page.getByTestId("ability-shape")).toHaveCount(0);
});

test("beside an open conversation the words keep clear of Moru", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 800 });
  await page.addInitScript(() => localStorage.setItem("atlas.talk.open", "on"));
  await openMyConstellation(page, () => WORK_YEARS.full);
  for (const date of ["2026-09-10", "2026-10-28", "2026-12-16"]) {
    const day = page.locator(`[data-date="${date}"]`);
    await day.hover();
    await expect(day).toHaveAttribute("data-shown", "true");
    const words = (await shownDay(page).boundingBox())!;
    const at = await middleX(moru(page));
    expect(words.x + words.width < at - 30 || words.x > at + 30).toBe(true);
    expect(words.y).toBeGreaterThanOrEqual((await page.getByTestId("day-grid-scroller").boundingBox())!.y);
  }
});

test("a day's words stand whole beside the edge of a year that scrolls", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await openMyConstellation(page, () => WORK_YEARS.full);
  const view = (await page.getByTestId("day-grid-scroller").boundingBox())!;
  const cells = await page.getByRole("gridcell").evaluateAll((all) => all.map((cell) => cell.getBoundingClientRect().left));
  const inView = cells.flatMap((left, index) => (left > view.x + 24 && left < view.x + view.width - 42 ? [index] : []));
  for (const index of [inView[0]!, inView.at(-1)!]) {
    const day = page.locator(`[data-day="${index}"]`);
    await day.hover();
    await expect(day).toHaveAttribute("data-shown", "true");
    const words = (await shownDay(page).boundingBox())!;
    expect(words.x).toBeGreaterThanOrEqual(view.x);
    expect(words.x + words.width).toBeLessThanOrEqual(view.x + view.width);
  }
});

test("where nothing could be counted the page says so and why, and opens Work second", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.empty);
  await expect(page.getByRole("heading", { name: "No day could be counted yet" })).toBeVisible();
  await expect(page.getByTestId("my-constellation-missing").getByRole("listitem")).toHaveCount(2);
  await expect(page.getByRole("link", { name: "Open Work" })).toBeVisible();
});

test("with no record there is one sentence and the door to Work", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.noDay);
  await expect(page.getByRole("heading", { name: "No day with an agent is recorded here yet" })).toBeVisible();
  await expect(page.getByTestId("day-grid")).toHaveCount(0);
  await page.getByTestId("my-constellation-said").getByRole("link", { name: "Open Work" }).click();
  await expect(page).toHaveURL(/\/work-status/);
});

test("a refused read says why, and Try again reads anew", async ({ page }) => {
  let isRefused = true;
  await openMyConstellation(page, () => (isRefused ? { refused: { code: "vault-unreadable", class: "outside", retry: { kind: "ask" } } } : WORK_YEARS.full));
  await expect(page.getByText("The folder could not be opened.")).toBeVisible();
  const status = page.getByTestId("my-constellation-status");
  await expect(status).toHaveText("");
  isRefused = false;
  await page.getByTestId("my-constellation-try-again").focus();
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("abilities")).toBeVisible();
  await expect(page.getByRole("heading", { name: /days with agents$/ })).toBeFocused();
  await expect(status).toHaveText(/days with agents$/);
});

test("a first read that broke off at Git offers Try again on its own line", async ({ page }) => {
  let year: WorkYear = WORK_YEARS.tooSlow;
  await openMyConstellation(page, () => year);
  year = WORK_YEARS.full;
  await page.getByTestId("my-constellation-missing").getByRole("button", { name: "Try again" }).click();
  await expect(page.getByTestId("ability-rows").locator("tbody tr")).toHaveCount(6);
  await expect(page.getByTestId("my-constellation-missing")).toHaveCount(0);
});

test("a person who leaves while the year is read and returns finds the same read, and its answer after", async ({ page }) => {
  let answer = (_: WorkYear) => {};
  const asked = await openMyConstellation(page, () => new Promise<WorkYear>((resolve) => (answer = resolve)));
  const tile = page.getByTestId("app-nav-rail-item-myConstellation");
  await expect(page.getByTestId("my-constellation-reading")).toBeVisible();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("my-constellation-page")).toHaveCount(0);
  await tile.click();
  await expect(page.getByTestId("my-constellation-reading")).toBeVisible();
  answer(WORK_YEARS.full);
  await expect(page.getByTestId("abilities")).toBeVisible();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("my-constellation-page")).toHaveCount(0);
  await tile.click();
  await expect(page.getByTestId("abilities")).toBeVisible();
  expect(asked()).toBe(1);
});

/** Lets the page draw `count` more frames. */
const framesPass = (page: Page, count: number) =>
  page.evaluate((left) => new Promise<void>((done) => {
    const next = () => (left-- > 0 ? requestAnimationFrame(next) : done());
    next();
  }), count);
const door = (page: Page) => page.getByRole("button", { name: "Moru, at rest" });
const cornerMoru = (page: Page) => page.getByTestId("moru-figure");
/** Where a Moru can be seen now: in the end exactly one place. */
const drawnMorus = (page: Page) =>
  page.evaluate(() => {
    const places = { ledge: '[data-testid="moru-on-ledge"] > [aria-hidden]', corner: '[data-testid="moru-figure"]', panel: '[data-testid="moru-seated-figure"]', leaving: '[data-testid="moru-fades-out"]', flight: '[data-testid="moru-flight"] > *' };
    const isDrawn = (figure: Element) => {
      const box = figure.getBoundingClientRect();
      const cut = figure.closest('[data-testid="day-grid-scroller"]')?.getBoundingClientRect();
      if (cut && (box.right <= cut.left || box.left >= cut.right)) return false;
      for (let part: Element | null = figure; part; part = part.parentElement) if (Number(getComputedStyle(part).opacity) < 0.05) return false;
      return box.width > 0;
    };
    return Object.entries(places).flatMap(([place, selector]) => [...document.querySelectorAll(selector)].filter(isDrawn).map(() => place));
  });
const openTalk = (page: Page) => page.getByTestId("moru-seated");

test("the Moru on the ledge is the one door to the talk, by a press as he walks and by the keyboard", async ({ page }) => {
  await withMotion(page);
  await openMyConstellation(page, () => WORK_YEARS.full);
  await expect(page.getByTestId("day-grid")).not.toHaveAttribute("data-arriving", "true");
  await expect(cornerMoru(page)).toHaveCount(0);
  await expect(door(page)).toHaveCount(1);
  await page.locator('[data-date="2026-08-05"]').hover();
  await expect.poll(async () => (await farFrom(page, page.locator(`[data-date="${TODAY}"]`))) > 60).toBe(true);
  expect(await drawnMorus(page)).toEqual(["ledge"]);
  // He walks on between the look and the press, so the pointer goes after him until a press begins on him.
  await expect(async () => {
    await page.mouse.up();
    const him = (await door(page).boundingBox())!;
    await page.mouse.move(him.x + him.width / 2, him.y + him.height / 2);
    await page.mouse.down();
    expect(await door(page).evaluate((button) => button.matches(":active"))).toBe(true);
  }).toPass({ intervals: [20] });
  await framesPass(page, 5);
  await page.mouse.up();
  await expect(openTalk(page)).toBeVisible();
  await expect(door(page)).toHaveCount(0);
  await expect.poll(() => drawnMorus(page)).toEqual(["panel"]);
  await page.keyboard.press("ControlOrMeta+j");
  await expect(openTalk(page)).toHaveCount(0);
  await expect.poll(() => drawnMorus(page)).toEqual(["ledge"]);
  await expect.poll(() => farFrom(page, page.locator(`[data-date="${TODAY}"]`))).toBeLessThan(20);
  await expect(door(page)).toBeFocused();
  await page.keyboard.press("Shift+Tab");
  await expect(page.locator('[role="gridcell"][tabindex="0"]')).toBeFocused();
  await page.keyboard.press("Tab");
  await expect(door(page)).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(openTalk(page)).toBeVisible();
});

test("while the year is read he reads it and is the door, and keeps the focus as it comes in", async ({ page }) => {
  let answer = (_: WorkYear) => {};
  await openMyConstellation(page, () => new Promise<WorkYear>((resolve) => (answer = resolve)));
  await expect(page.getByTestId("my-constellation-reading")).toBeVisible();
  await expect.poll(() => drawnMorus(page)).toEqual(["ledge"]);
  await door(page).focus();
  answer(WORK_YEARS.full);
  await expect(page.getByTestId("abilities")).toBeVisible();
  await expect(door(page)).toBeFocused();
  expect(await drawnMorus(page)).toEqual(["ledge"]);
});

test("with no day recorded he stands in the corner", async ({ page }) => {
  await openMyConstellation(page, () => WORK_YEARS.noDay);
  await expect(page.getByTestId("my-constellation-said")).toBeVisible();
  await expect.poll(() => drawnMorus(page)).toEqual(["corner"]);
  await expect(door(page)).toHaveCount(1);
});

test("scrolled out of view in a year that is cut, he is in the corner until he is back", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 800 });
  await openMyConstellation(page, () => WORK_YEARS.full);
  await expect(page.getByRole("grid")).toBeVisible();
  await expect(cornerMoru(page)).toHaveCount(0);
  const year = page.getByTestId("day-grid-scroller");
  await year.evaluate((box) => (box.scrollLeft = 0));
  await expect.poll(() => drawnMorus(page)).toEqual(["corner"]);
  await year.evaluate((box) => (box.scrollLeft = box.scrollWidth));
  await expect(cornerMoru(page)).toHaveCount(0);
  await door(page).click();
  await expect(openTalk(page)).toBeVisible();
  await expect(moru(page)).toBeInViewport();
  await page.keyboard.press("ControlOrMeta+j");
  await expect(door(page)).toBeFocused();
  await expect(cornerMoru(page)).toHaveCount(0);
});

for (const { next, stallMs } of [{ next: "git", stallMs: 0 }, { next: "workStatus", stallMs: 0 }, { next: "git", stallMs: 300 }] as const) {
  test(`entering from Git and leaving to ${next}${stallMs ? ", each drawn late" : ""}, no frame shows two of him at full strength`, async ({ page }) => {
    await withMotion(page);
    await openMyConstellation(page, () => WORK_YEARS.full);
    await expect(door(page)).toHaveCount(1);
    await page.getByTestId("app-nav-rail-item-git").click();
    await expect(cornerMoru(page)).toBeVisible();
    await expect(page.locator("html[data-route-crossfade]")).toHaveCount(0);
    await page.evaluate((stall) => {
      // The next screen is on and its first frame waits, as on a busy computer.
      new MutationObserver(() => {
        if (document.documentElement.getAttribute("data-route-crossfade") !== "arriving") return;
        for (const until = performance.now() + stall; performance.now() < until; );
      }).observe(document.documentElement, { attributeFilter: ["data-route-crossfade"] });
      const partsOf = (selector: string) => {
        const parts: Element[] = [];
        for (let part = document.querySelector(selector); part; part = part.parentElement) parts.push(part);
        return parts;
      };
      const strength = (selector: string) => {
        const parts = partsOf(selector);
        return parts.length ? parts.reduce((shown, part) => shown * Number(getComputedStyle(part).opacity), 1) : 0;
      };
      const seen: [number, number, number][] = [];
      Object.assign(window, { seenOfHim: seen });
      let lastMs = Number(document.timeline.currentTime);
      let waiting = new Set<Animation>();
      // A fade reads as its first value until the page hears that it began, and by then it may have run for frames.
      const msSinceLastLook = () => {
        const nowMs = Number(document.timeline.currentTime);
        const fades = ['[data-testid="moru-figure"]', '[data-testid="moru-fades-out"]'].flatMap(partsOf).flatMap((part) => part.getAnimations());
        const began = fades.filter((fade) => waiting.has(fade) && fade.startTime !== null).map((fade) => Number(fade.startTime));
        const tookMs = nowMs - Math.min(lastMs, ...began);
        waiting = new Set(fades.filter((fade) => fade.pending));
        lastMs = nowMs;
        return tookMs;
      };
      const look = () => {
        seen.push([Math.max(strength('[data-testid="moru-figure"]'), strength('[data-testid="moru-fades-out"]')), strength('[data-testid="moru-on-ledge"]'), msSinceLastLook()]);
        requestAnimationFrame(look);
      };
      look();
    }, stallMs);
    await page.getByTestId("app-nav-rail-item-myConstellation").click();
    await expect(page.getByTestId("day-grid")).toBeVisible();
    await expect(page.locator("html[data-route-crossfade]")).toHaveCount(0);
    await framesPass(page, 12);
    await page.getByTestId(`app-nav-rail-item-${next}`).click();
    await expect(page.getByTestId("my-constellation-page")).toHaveCount(0);
    await expect(page.locator("html[data-route-crossfade]")).toHaveCount(0);
    await framesPass(page, 12);
    const seen = await page.evaluate(() => (window as unknown as { seenOfHim: [number, number, number][] }).seenOfHim);
    expect(seen.filter(([corner, ledge]) => corner + ledge > 1.35)).toEqual([]);
    // He comes in with the page, in its short fade: a frame drawn late holds most of it, so only frames that follow at once on the clock of his fade can jump.
    const jumps = seen.slice(1).filter(([corner, , tookMs], at) => tookMs < 25 && Math.abs(corner - seen[at]![0]) > 0.7);
    expect(jumps).toEqual([]);
  });
}

test("with the talk open already, no Moru walks the year from its first frame", async ({ page }) => {
  await withMotion(page);
  await page.addInitScript(() => localStorage.setItem("atlas.talk.open", "on"));
  await openMyConstellation(page, () => WORK_YEARS.full);
  await expect(openTalk(page)).toBeVisible();
  await page.getByTestId("app-nav-rail-item-git").click();
  await expect(page.getByTestId("my-constellation-page")).toHaveCount(0);
  await page.evaluate(() => {
    const seen = { count: 0, strongest: 0 };
    Object.assign(window, { seenOnLedge: seen });
    const look = () => {
      const figure = document.querySelector('[data-testid="moru-on-ledge"] > [aria-hidden]');
      if (figure) {
        seen.count += 1;
        seen.strongest = Math.max(seen.strongest, Number(getComputedStyle(figure).opacity));
      }
      requestAnimationFrame(look);
    };
    look();
  });
  await page.getByTestId("app-nav-rail-item-myConstellation").click();
  await expect(page.getByTestId("day-grid")).toBeVisible();
  await page.locator('[data-date="2026-12-16"]').hover();
  await expect(shownDay(page)).toBeVisible();
  await framesPass(page, 12);
  const seen = await page.evaluate(() => (window as unknown as { seenOnLedge: { count: number; strongest: number } }).seenOnLedge);
  expect(seen.count).toBeGreaterThan(10);
  expect(seen.strongest).toBe(0);
  expect(await drawnMorus(page)).toEqual(["panel"]);
});

test("a person Git has no name for is led to its form, and is counted on the way back", async ({ page }) => {
  let hasName = false;
  await page.clock.setFixedTime(`${TODAY}T12:00:00`);
  await installGitBridge(page, {});
  await answerRepository(page, { changes: [changesWith([], { branch: "main" })] });
  await answerCommits(page, { commits: [], identity: identityWhere({ name: null, email: null }) });
  await fakeOperations(page, { agent_work_year: () => (hasName ? WORK_YEARS.full : WORK_YEARS.empty), agent_work_year_so_far: () => null });
  await mountDesktopVault(page);
  const openYear = () => page.getByTestId("app-nav-rail-item-myConstellation").click();
  await openYear();
  await page.getByTestId("my-constellation-set-name").click();
  const name = page.getByTestId("git-account-panel").getByTestId("git-name-name");
  await expect(name).toBeFocused();
  await name.fill("Kim");
  await page.getByTestId("git-account-panel").getByTestId("git-name-email").fill("kim@work.example");
  await page.getByTestId("git-account-panel").getByTestId("git-name-set").click();
  await expect(page.getByTestId("git-account-author")).toContainText("Kim");
  hasName = true;
  await openYear();
  await expect(page.getByRole("heading", { level: 2, name: /^\d+ days with agents$/ })).toBeVisible();
});

test("on a page scrolled down, a day walked to by key shows its words whole under the title bar", async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await openMyConstellation(page, () => WORK_YEARS.full);
  await page.getByRole("gridcell", { name: /December 28/ }).focus();
  await page.keyboard.press("End");
  await page.getByTestId("app-shell-body-slot").evaluate((slot) => (slot.scrollTop = 140));
  await page.keyboard.press("ArrowUp");
  const bar = (await page.locator("[data-page-header-bar]").boundingBox())!;
  await expect.poll(async () => (await shownDay(page).boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
});
