import { expect, test, type Page } from "@playwright/test";

import download from "../../../messages/en/download.json" with { type: "json" };
import en from "../../../messages/en/overview.json" with { type: "json" };
import ko from "../../../messages/ko/overview.json" with { type: "json" };
import { DAY_STEPS } from "../../../src/views/download/lib/phone/day";
import { addressOf, PARTS } from "../../../src/views/download/lib/phone/part-names";
import words from "../../../src/views/download/lib/phone/window-words.ko.json" with { type: "json" };
import measured from "../../../src/views/download/lib/play/places.en.json" with { type: "json" };
import { CHAPTERS } from "../../../src/views/download/lib/play/chapters";
import { ON_A_PHONE } from "../browsers-of-each-system";
import { waitFrames } from "../settle";

/** The Overview: one window of the app played by hand, and six scenes under it that each play once in view. A phone has a page of its own. */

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

  const shown = (page: Page) => page.getByTestId("overview-phone-window");
  const stands = (page: Page, moment: string) => expect(shown(page), `the window shows ${moment}`).toHaveAttribute("data-at", moment);
  /** Playwright moves the page itself to reach a button that still moves, so a press waits for the page to rest. */
  const pressAtRest = async (page: Page, id: string) => {
    const button = page.getByTestId(id);
    await expect(async () => {
      const before = await button.boundingBox();
      await waitFrames(page, 6);
      expect(await button.boundingBox()).toEqual(before);
      await expect(button).toBeInViewport({ ratio: 1, timeout: 100 });
    }).toPass({ timeout: 10_000 });
    await button.tap();
  };
  const openPhone = async (page: Page, path = "/en/overview/") => {
    await page.goto(path, { waitUntil: "load" });
    await expect(shown(page)).toBeVisible();
    // The wide window leaves the page once its code runs.
    await expect(page.getByTestId("overview-start")).toHaveCount(0);
  };

  test("a press starts a task, answers a question, merges a branch and takes that back, twice", async ({ page }) => {
    await openPhone(page, "/ko/overview/");
    for (const time of ["first", "again"]) {
      await stands(page, "start");
      await pressAtRest(page, "overview-phone-start");
      await stands(page, "handOff");
      await page.getByRole("button", { name: ko.phone.steps.answer.name, exact: true }).tap();
      await stands(page, "answer");
      await pressAtRest(page, "overview-phone-allow");
      await expect(shown(page).getByRole("status").filter({ hasText: words.allowed }), time).toBeVisible();
      await stands(page, "check");
      await page.getByRole("button", { name: ko.phone.steps.merge.name, exact: true }).tap();
      await stands(page, "merge");
      const merge = page.getByTestId("overview-phone-merge");
      await pressAtRest(page, "overview-phone-merge");
      await expect(shown(page).getByRole("status").filter({ hasText: words.merged })).toBeVisible();
      await expect(merge).toHaveText(words.undo);
      await merge.tap();
      await expect(merge).toHaveText(words.merge);
      await page.getByTestId("overview-phone").evaluate((section) => section.scrollIntoView());
    }
  });

  test("a finger moves the page through the five steps, and the window stays", async ({ page }) => {
    await openPhone(page);
    const touch = await page.context().newCDPSession(page);
    const seen = new Set<string>();
    await expect(async () => {
      // Moved step by step as a finger does: a whole scroll asked of Chromium at once moved no page on Linux.
      const from = { x: 195, y: 560 };
      await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [from] });
      for (let moved = 20; moved <= 240; moved += 20) {
        await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from.x, y: from.y - moved }] });
        await waitFrames(page, 1);
      }
      await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
      seen.add((await shown(page).getAttribute("data-at"))!);
      expect([...seen].at(-1)).toBe("merge");
    }).toPass({ timeout: 20_000 });
    expect([...seen].filter((moment) => moment !== "start")).toEqual(DAY_STEPS);
    await expect(shown(page)).toBeInViewport({ ratio: 1 });
  });

  test("sends the page to a computer: the phone's own sheet, or else the address copied", async ({ page }) => {
    await page.addInitScript(() => {
      const given: unknown[] = [];
      Object.assign(window, { given });
      Object.defineProperty(navigator, "share", { configurable: true, value: async (data: unknown) => void given.push(data) });
      Object.defineProperty(navigator, "clipboard", { configurable: true, value: { writeText: async (text: string) => void given.push(text) } });
    });
    await openPhone(page);
    const address = new URL("/en/overview/", page.url()).href;
    const given = () => page.evaluate(() => (window as unknown as { given: unknown[] }).given);
    await page.getByTestId("overview-bar-send").tap();
    await expect.poll(given).toEqual([expect.objectContaining({ url: address })]);
    await page.evaluate(() => Object.defineProperty(navigator, "share", { value: undefined }));
    await page.getByTestId("overview-phone-send").tap();
    await expect.poll(given).toContain(address);
    await expect(page.getByTestId("overview-phone-send")).toHaveText(download.phone.sent);
  });

  test("an address that names a chapter or a step of the wide page opens where a phone tells it", async ({ page }) => {
    for (const [hash, moment] of [["waiting", "answer"], ["step-3", "check"], ["merge", "merge"]] as const) {
      await page.goto("about:blank");
      await openPhone(page, `/en/overview/#${hash}`);
      await stands(page, moment);
    }
    await page.goto("about:blank");
    await openPhone(page, "/en/overview/#accounts");
    await expect(page.getByRole("heading", { name: en.phone.accounts.name })).toBeInViewport();
  });

  test("asked for no movement, every step is there and nothing moves", async ({ page }) => {
    await page.emulateMedia({ reducedMotion: "reduce" });
    await openPhone(page);
    for (const step of DAY_STEPS) {
      await page.getByRole("button", { name: en.phone.steps[step].name, exact: true }).first().tap();
      await stands(page, step);
      const moves = await page.evaluate(() =>
        document
          .getAnimations()
          // The stylesheet cuts every transition to an instant there; what lasts longer is motion.
          .filter((run) => run.playState === "running" && Number(run.effect!.getTiming().duration) > 20)
          .map((run) => (run instanceof CSSTransition ? run.transitionProperty : (run as CSSAnimation).animationName)),
      );
      expect(moves, step).toEqual([]);
    }
  });

  test("fetches none of the wide page's pictures", async ({ page }) => {
    const pictures: string[] = [];
    page.on("request", (request) => { if (request.url().includes("/gateway/overview/")) pictures.push(new URL(request.url()).pathname); });
    await openPhone(page);
    await waitFrames(page, 30);
    for (const picture of await page.locator("main img").filter({ visible: true }).all()) await picture.scrollIntoViewIfNeeded();
    await expect.poll(() => [...new Set(pictures)].sort()).toEqual(["part-map", "phone-branches", "wide-report"].map((name) => `/gateway/overview/${name}.en.webp`));
  });

  test("the list of features leads to each, with its screen, and back to the list", async ({ page }) => {
    await openPhone(page);
    const list = page.getByRole("navigation", { name: en.phone.parts.title });
    await expect(list.getByRole("link")).toHaveCount(PARTS.length + 1);
    for (const part of PARTS) {
      const link = list.locator(`a[href="#${addressOf(part)}"]`);
      await link.tap();
      const section = page.locator(`[data-part="${part}"]`);
      await expect(section.getByRole("heading", { level: 2 })).toBeInViewport({ ratio: 1 });
      for (const picture of await section.locator("img").all()) {
        await picture.scrollIntoViewIfNeeded();
        await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.naturalWidth), part).toBeGreaterThan(0);
      }
      await page.goBack();
      await expect(link).toBeInViewport();
    }
    await list.locator('a[href="#rest"]').tap();
    await expect(page.getByTestId("overview-rest").getByRole("heading", { name: en.rest.moru.name })).toBeInViewport();
    await expect(page.getByTestId("overview-rest").getByRole("heading", { name: en.rest.tickets.name })).toBeHidden();
  });

  test("what an agent changed goes back by hand and comes back, twice", async ({ page }) => {
    await openPhone(page, "/ko/overview/#feature-git");
    const screen = page.getByTestId("overview-phone-undo");
    const tap = async (place: string, leads: string) => {
      await screen.locator(`[data-press="${place}"]`).tap();
      await expect(screen).toHaveAttribute("data-moment", leads);
    };
    for (const says of ["first", "again"]) {
      await expect(screen, says).toHaveAttribute("data-moment", "changed");
      await tap("back", "asked");
      await tap("cancel", "changed");
      await tap("back", "asked");
      await tap("go", "back");
      await expect(page.getByText(ko.phone.parts.git.hint.back)).toBeVisible();
      await tap("bring", "again");
      await tap("go", "changed");
    }
  });

  for (const locale of ["en", "ko", "ja", "zh"]) {
    for (const width of [320, PHONE.width]) {
      test(`${locale}: at ${width} wide the page moves down only, and what to press is whole`, async ({ page }) => {
        await page.setViewportSize({ width, height: PHONE.height });
        await openPhone(page, `/${locale}/overview/`);
        await expect(page.getByTestId("overview-phone-start")).toBeInViewport({ ratio: 1 });
        for (const part of await page.locator("header button, header a, [data-testid=overview-phone] nav button").all()) {
          if (!(await part.isVisible())) continue;
          const box = (await part.boundingBox())!;
          expect.soft(box.x + box.width, await part.innerText()).toBeLessThanOrEqual(width);
        }
        expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
        const beyond = await page.getByTestId("overview-phone-parts").evaluate((parts) => [...parts.querySelectorAll("h2, h3, p, a, a > *, img")].filter((each) => each.getBoundingClientRect().right > innerWidth + 0.5 || each.scrollWidth > each.clientWidth + 1 && getComputedStyle(each).display !== "inline").map((each) => each.textContent));
        expect(beyond).toEqual([]);
      });
    }
  }

  test.describe("with scripting off", () => {
    test.use({ javaScriptEnabled: false });

    test("every step's words can be read", async ({ page }) => {
      await page.goto("/en/overview/", { waitUntil: "load" });
      for (const step of DAY_STEPS) await expect(page.getByRole("heading", { name: en.phone.steps[step].says })).toBeVisible();
      for (const part of PARTS) await expect(page.getByText(en.phone.parts[part].what)).toBeVisible();
    });
  });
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
