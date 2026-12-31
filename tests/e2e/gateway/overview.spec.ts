import { expect, test, type Page } from "@playwright/test";

import en from "../../../messages/en/overview.json" with { type: "json" };
import measured from "../../../src/views/download/lib/play/places.en.json" with { type: "json" };
import { CHAPTERS } from "../../../src/views/download/lib/play/chapters";
import { ON_A_PHONE } from "../browsers-of-each-system";
import { waitFrames } from "../settle";

/** The Overview: one window of the app played by hand, and six scenes under it that each play once in view. */

const LAPTOP = { width: 1440, height: 900 };
const PHONE = { width: 390, height: 844 };
/** What a visitor presses, in order; `next` moments the app goes on to by itself are not listed. */
const PRESSED = ["start", "waits", "asks", "finished", "report", "goesOn", "map", "payments", "branches", "conflict", "cancelled", "next", "accounts", "workAccount"];

const player = (page: Page) => page.getByTestId("overview-start");
const press = (page: Page) => page.getByTestId("overview-press");
const isAt = (page: Page, moment: string) => expect(player(page), `the window shows ${moment}`).toHaveAttribute("data-at", moment, { timeout: 15_000 });

async function open(page: Page, path = "/en/overview/", viewport: { width: number; height: number } = LAPTOP) {
  await page.setViewportSize(viewport);
  await page.goto(path, { waitUntil: "load" });
  await expect(page.locator("h1")).toBeVisible();
  // What to press is laid over the picture once the page's code runs.
  await expect(press(page)).toBeVisible();
}

test("is played to its end by hand, by keys alone, and again; the window never moves", async ({ page }) => {
  await open(page);
  const window = page.getByTestId("overview-window");
  const stood = await window.boundingBox();
  for (const moment of PRESSED) {
    await isAt(page, moment);
    await press(page).click();
    expect(await window.boundingBox(), `at ${moment}`).toEqual(stood);
  }
  await isAt(page, "end");
  const again = player(page).getByRole("button", { name: en.story.again });
  await again.focus();
  await page.keyboard.press("Enter");
  await isAt(page, "start");
  await press(page).focus();
  for (const moment of PRESSED) {
    await isAt(page, moment);
    await expect(press(page), `the key stays on what to press at ${moment}`).toBeFocused();
    await page.keyboard.press("Enter");
  }
  await isAt(page, "end");
  await expect(again).toBeFocused();
});

test("what blinks at a press is the place that was pressed, not the next one", async ({ page }) => {
  await open(page);
  const pressed = (await press(page).boundingBox())!;
  const blinked = await press(page).evaluate(async (button) => {
    (button as HTMLElement).click();
    await new Promise(requestAnimationFrame);
    const flash = document.querySelector('[data-testid="overview-flash"]')!;
    const { x, y } = flash.getBoundingClientRect();
    return flash.getAnimations().length > 0 ? { x, y } : null;
  });
  await isAt(page, "waits");
  expect(Math.hypot(blinked!.x - pressed.x, blinked!.y - pressed.y)).toBeLessThan(1);
});

test("the name Payments on the map can be pressed, not only its mark", async ({ page }) => {
  await open(page, "/en/overview/#step-4");
  await isAt(page, "goesOn");
  await press(page).click();
  await isAt(page, "map");
  const { point, press: box } = measured.low.moments.map;
  const frame = (await page.getByTestId("overview-window").boundingBox())!;
  const scale = frame.width / 1488;
  // The mark stands under its name, and the needle at the mark.
  await page.mouse.click(frame.x + point[0] * scale, frame.y + (box[1] + 14) * scale);
  await isAt(page, "payments");
});

test("a press beside the right place changes nothing, and a step's name goes there at once", async ({ page }) => {
  await open(page);
  await page.getByTestId("overview-window").click({ position: { x: 20, y: 300 } });
  await isAt(page, "start");
  await player(page).getByRole("button", { name: en.story.steps.merge }).click();
  await isAt(page, "branches");
  await expect(page.getByTestId("overview-said")).toContainText(en.story.moments.branches.now);
  // The app goes on by itself only from the step that was asked for.
  await player(page).getByRole("button", { name: en.story.steps.handOff }).click();
  await isAt(page, "start");
});

test("a branch is carried onto main by hand; let go elsewhere it goes back", async ({ page }) => {
  await open(page, "/en/overview/#step-5");
  await isAt(page, "branches");
  const row = (await press(page).boundingBox())!;
  const frame = (await page.getByTestId("overview-window").boundingBox())!;
  const lift = async (to: { x: number; y: number }) => {
    await page.mouse.move(row.x + 60, row.y + row.height / 2);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 6 });
    await page.mouse.up();
  };
  await lift({ x: frame.x + frame.width * 0.7, y: frame.y + frame.height * 0.8 });
  await isAt(page, "branches");
  await expect(press(page)).toBeVisible();
  // `main` stands at the top of the list of branches.
  await expect(async () => {
    await lift({ x: frame.x + frame.width * 0.12, y: frame.y + frame.height * 0.1 });
    await expect(player(page)).toHaveAttribute("data-at", "conflict", { timeout: 1_500 });
  }).toPass({ timeout: 15_000 });
});

test("each scene plays once when it comes into view, only one at a time, and rests on its last beat", async ({ page }) => {
  await open(page);
  const chapters = page.getByTestId("overview-chapter");
  expect(await chapters.evaluateAll((all) => all.map(({ id }) => id))).toEqual([...CHAPTERS]);
  await expect(page.locator("#tasks"), "nothing plays out of view").toHaveAttribute("data-scene", "waits");
  await page.locator("#tasks").evaluate((chapter) => chapter.scrollIntoView());
  await expect(page.locator("#tasks")).toHaveAttribute("data-scene", "plays");
  await page.locator("#waiting").evaluate((chapter) => chapter.scrollIntoView());
  await expect(page.locator("#waiting")).toHaveAttribute("data-scene", "plays");
  await expect(page.locator("#tasks"), "the one left behind stands on its last beat").toHaveAttribute("data-scene", "rests");
  await expect(page.locator("#waiting")).toHaveAttribute("data-scene", "rests", { timeout: 15_000 });
  await expect(page.locator("#waiting")).toHaveAttribute("data-beat", "2");
  await page.locator("#waiting").getByRole("button", { name: en.chapters.waiting.step1 }).click();
  await expect(page.locator("#waiting")).toHaveAttribute("data-beat", "0");
  await page.locator("#waiting").getByRole("button", { name: en.chapters.replay }).click();
  await expect(page.locator("#waiting")).toHaveAttribute("data-scene", "plays");
  await expect(chapters.and(page.locator('[data-scene="plays"]'))).toHaveCount(1);
});

test("asked for no movement: a scene stands on its last beat, and a press still changes the window", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page);
  await press(page).click();
  await isAt(page, "waits");
  const tasks = page.locator("#tasks");
  await tasks.evaluate((chapter) => chapter.scrollIntoView());
  await expect(tasks).toHaveAttribute("data-scene", "rests");
  await expect(tasks).toHaveAttribute("data-beat", "2");
  await expect(tasks.getByRole("button", { name: en.chapters.replay })).toBeHidden();
  await tasks.getByRole("button", { name: en.chapters.tasks.step1 }).click();
  await expect(tasks).toHaveAttribute("data-beat", "0");
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, isMobile: true, viewport: PHONE, userAgent: ON_A_PHONE });

  test("is played by touch, and a finger that starts on the window scrolls the page", async ({ page }) => {
    await open(page, "/ko/overview/", PHONE);
    for (const moment of PRESSED) {
      await isAt(page, moment);
      await press(page).tap();
    }
    await isAt(page, "end");
    await page.getByTestId("overview-window").scrollIntoViewIfNeeded();
    const window = (await page.getByTestId("overview-window").boundingBox())!;
    const touch = await page.context().newCDPSession(page);
    const from = { x: window.x + window.width / 2, y: window.y + window.height * 0.7 };
    // Moved step by step as a finger does: a whole scroll asked of Chromium at once moved no page on Linux.
    await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
    for (let moved = 20; moved <= 300; moved += 20) {
      await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x, y: from.y - moved }] });
      await waitFrames(page, 1);
    }
    await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    await expect(async () => {
      expect((await page.getByTestId("overview-window").boundingBox())!.y).toBeLessThan(window.y - 200);
    }).toPass({ timeout: 5_000 });
  });

  test("lays the six subjects down one by one as the page moves, then opens them in detail below", async ({ page }) => {
    await open(page, "/en/overview/", { width: 375, height: 553 });
    await expect(page.getByTestId("overview-dock-send"), "the button lies over the window that is played").not.toBeInViewport();
    const deck = page.getByTestId("overview-phone-deck");
    const toTurn = (turn: number) =>
      deck.evaluate((section, share) => {
        let host = section.parentElement!;
        while (!/auto|scroll/.test(getComputedStyle(host).overflowY)) host = host.parentElement!;
        host.scrollTop += section.getBoundingClientRect().top + share * (section.clientHeight - host.clientHeight);
      }, turn / CHAPTERS.length);
    const seen = () =>
      deck.locator('[data-part="words"]').evaluateAll((all) =>
        all.flatMap((words) => (words.checkVisibility({ visibilityProperty: true }) && Number(getComputedStyle(words).opacity) > 0.9 ? [words.parentElement!.dataset.stop] : [])),
      );
    const stops = [...CHAPTERS, "computer"];
    for (const [turn, stop] of stops.entries()) {
      await toTurn(turn);
      await expect.poll(seen, `the words at turn ${turn}`).toEqual([stop]);
      const shown = deck.locator(`[data-stop="${stop}"]`);
      const picture = (await (stop === "computer" ? shown.locator("img").first() : shown.locator('[data-part="card"]')).boundingBox())!;
      const words = (await shown.locator('[data-part="words"] p').boundingBox())!;
      const dock = (await page.getByTestId("overview-dock-send").boundingBox())!;
      expect.soft(words.y + words.height, `${stop}: its words on its picture`).toBeLessThanOrEqual(picture.y);
      expect.soft(picture.y + picture.height, `${stop}: its picture under the button`).toBeLessThanOrEqual(dock.y);
    }
    const report = page.locator("#report");
    await expect(report.getByTestId("chapter-stage")).toBeHidden();
    await report.getByRole("button", { name: en.chapters.report.head1 }).click();
    await expect(report.getByTestId("chapter-stage")).toBeVisible();
    await page.goto("about:blank");
    await page.goto("/en/overview/#merge", { waitUntil: "load" });
    await expect(page.locator("#merge").getByTestId("chapter-stage"), "an address that points into a fold opens it").toBeVisible();
  });

  for (const locale of ["en", "ko", "ja", "zh"]) {
    test(`${locale}: scrolls down only`, async ({ page }) => {
      await open(page, `/${locale}/overview/`, PHONE);
      const beside = await page.evaluate(() =>
        [...document.querySelectorAll<HTMLElement>("main *")].filter((part) => part.checkVisibility({ opacityProperty: true }) && part.getBoundingClientRect().right > innerWidth + 1).map((part) => part.outerHTML.slice(0, 120)),
      );
      expect(beside).toEqual([]);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(PHONE.width);
    });
  }
});

for (const locale of ["en", "ko", "ja", "zh"]) {
  test(`${locale}: the claim, what to do and most of the window stand in a 1440x900 window`, async ({ page }) => {
    await open(page, `/${locale}/overview/`);
    await expect(page.locator("h1")).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("overview-now")).toBeInViewport({ ratio: 1 });
    await expect(press(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByTestId("overview-window")).toBeInViewport({ ratio: 0.8 });
  });
}

test("loads the first picture alone until somebody plays", async ({ page }) => {
  const pictures: string[] = [];
  page.on("request", (request) => { if (request.url().includes("/gateway/overview/")) pictures.push(new URL(request.url()).pathname); });
  await open(page);
  await waitFrames(page, 30);
  expect(pictures).toEqual(["/gateway/overview/low-start.en.webp"]);
  await press(page).click();
  await isAt(page, "waits");
  expect(pictures.length).toBeGreaterThan(3);
});

test("an old link lands on what holds it now", async ({ page }) => {
  await page.setViewportSize(LAPTOP);
  for (const [from, to, holds] of [
    ["/en/download/#faq", /\/en\/guide\/trust\/$/, "h1"],
    ["/en/download/#wait", /\/en\/overview\/#waiting$/, "#waiting"],
    ["/en/overview/#git", /\/en\/overview\/#merge$/, "#merge"],
    ["/en/overview/#same-part", /\/en\/overview\/#overlap$/, "#overlap"],
    ["/en/overview/#tiles", /\/en\/overview\/#rest$/, "#rest"],
    ["/en/overview/#teach", /\/en\/guide\/organization-folder\/$/, "h1"],
  ] as const) {
    await page.goto("about:blank");
    await page.goto(from);
    await expect(page).toHaveURL(to);
    await expect(page.locator(holds).first()).toBeInViewport();
  }
});

test("shows no Windows visitor the Mac's file before the page's code comes", async ({ browser }) => {
  const context = await browser.newContext({ userAgent: "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/143.0.0.0 Safari/537.36" });
  const page = await context.newPage();
  let letCodeCome = () => {};
  const held = new Promise<void>((resolve) => { letCodeCome = resolve; });
  await page.route(/\/assets\/.*\.js$/, async (route) => {
    await held;
    await route.continue();
  });
  await page.goto("/en/overview/", { waitUntil: "commit" });
  await expect(page.locator("h1")).toBeVisible();
  await expect(page.getByTestId("overview-hero-file")).toBeHidden();
  await expect(page.getByTestId("overview-closing-file")).toBeHidden();
  letCodeCome();
  await expect(page.getByTestId("overview-hero-file")).toContainText("Windows");
  await context.close();
});
