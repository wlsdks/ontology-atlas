import { expect, test, type Page } from "@playwright/test";

/**
 * The Overview is a finished task over four example ones: the report of what the agent left out on the
 * first screen, then the app's task list beside the task that waits, which a visitor answers on the page.
 */

const LOCALES = ["en", "ko", "ja", "zh"];
const DESKTOP = { width: 1512, height: 900 };
const PHONE = { width: 390, height: 844 };

async function open(page: Page, path: string, viewport: { width: number; height: number }) {
  await page.setViewportSize(viewport);
  await page.goto(path, { waitUntil: "networkidle" });
  await expect(page.getByTestId("gateway-hero")).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
}

const box = async (page: Page, testId: string) => (await page.getByTestId(testId).boundingBox())!;

/** Where the parts under the answer stand, measured from the task's own top so a scroll does not count. */
const below = (page: Page) =>
  page.evaluate(() => {
    const top = (id: string) => document.querySelector(`[data-testid="${id}"]`)!.getBoundingClientRect().top;
    return ["gateway-same-part", "gateway-quiet", "gateway-closing"].map((id) => Math.round(top(id) - top("gateway-waiting")));
  });

/** The one picture of the list a visitor sees; the others wait their turn unseen. */
const seenList = (page: Page) => page.getByTestId("gateway-tasks").locator("img:visible");
const listPicture = (page: Page) => seenList(page).evaluate((img: HTMLImageElement) => img.currentSrc);

/** Each kind of press on a control already in view. */
const PRESSES = {
  mouse: (page: Page, testId: string) => page.getByTestId(testId).click(),
  keyboard: async (page: Page, testId: string) => {
    await page.getByTestId(testId).focus();
    await page.keyboard.press("Enter");
  },
};

test.describe("overview: the task that waits", () => {
  for (const [size, viewport] of [["1512", DESKTOP], ["390", PHONE]] as const) {
    for (const [by, press] of Object.entries(PRESSES)) {
      test(`${size} by ${by}: Allow runs the command, Deny does not, and each can be asked again`, async ({ page }) => {
        await open(page, "/en/overview/", viewport);
        const task = page.getByTestId("gateway-waiting");
        await task.scrollIntoViewIfNeeded();
        const title = task.getByRole("heading", { level: 2 });
        await expect(title).toHaveText("One of four tasks is waiting for your answer.");
        const before = await below(page);

        for (const { button, state, says, shows } of [
          { button: "gateway-allow", state: "allowed", says: "It is running. No agent waits for you.", shows: "The command is running." },
          { button: "gateway-deny", state: "denied", says: "It did not run. No agent waits for you.", shows: "The tests are running." },
        ]) {
          await press(page, button);
          await expect(title).toHaveText(says);
          await expect(task.getByRole("img", { name: shows })).toBeVisible();
          await expect(page.getByTestId("gateway-allow")).toBeHidden();
          await expect(page.getByTestId(`gateway-again-${state}`)).toBeFocused();
          await expect.poll(() => listPicture(page)).toContain(`work-list-${state}-`);
          expect(await below(page), "an answer moved what stands below it").toEqual(before);

          await press(page, `gateway-again-${state}`);
          await expect(title).toHaveText("One of four tasks is waiting for your answer.");
          await expect(page.getByTestId("gateway-allow")).toBeFocused();
          await expect.poll(() => listPicture(page)).toContain("work-list-waits-");
        }
      });
    }
  }

  test("until the next pictures have arrived the list and the question stay as they are, never empty", async ({ page }) => {
    let release = () => {};
    const held = new Promise<void>((resolve) => {
      release = resolve;
    });
    const asked: string[] = [];
    await page.route(/work-(?:list-allowed|runs-allowed)/, async (route) => {
      asked.push(route.request().url());
      await held;
      await route.continue();
    });
    await page.setViewportSize(DESKTOP);
    await page.goto("/en/overview/", { waitUntil: "domcontentloaded" });
    await expect.poll(() => seenList(page).evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
    /* Every frame from here on must hold a drawn list and a drawn piece in the answer's box. */
    await page.evaluate(() => {
      const empty: string[] = [];
      Object.assign(window, { __emptyFrames: empty });
      const drawn = (box: string) =>
        [...document.querySelectorAll<HTMLImageElement>(`${box} img`)].filter((img) => getComputedStyle(img).visibility === "visible").some((img) => img.complete && img.naturalWidth > 0);
      const look = () => {
        for (const box of ['[data-testid="gateway-tasks"]', '[data-testid="gateway-waiting"]']) if (!drawn(box)) empty.push(box);
        requestAnimationFrame(look);
      };
      requestAnimationFrame(look);
    });

    await page.getByTestId("gateway-allow").click();
    await expect.poll(() => asked.some((url) => url.includes("work-list-allowed"))).toBe(true);
    await expect(page.getByRole("img", { name: /It wants to run a command that sends/ })).toBeVisible();
    expect(await listPicture(page)).toContain("work-list-waits-");
    release();
    await expect(page.getByRole("img", { name: "The command is running." })).toBeVisible();
    await expect.poll(() => listPicture(page)).toContain("work-list-allowed-");
    expect(await page.evaluate(() => [...new Set((window as unknown as { __emptyFrames: string[] }).__emptyFrames)])).toEqual([]);
  });

  test("the buttons lie over the drawn ones, and a phone's are tall enough for a finger", async ({ page }) => {
    for (const viewport of [DESKTOP, PHONE]) {
      await open(page, "/ko/overview/", viewport);
      const question = await box(page, "gateway-answer-waits");
      const [allow, deny] = [await box(page, "gateway-allow"), await box(page, "gateway-deny")];
      expect(allow.x).toBeGreaterThan(question.x);
      expect(deny.x).toBeGreaterThan(allow.x + allow.width);
      expect(deny.y + deny.height).toBeLessThan(question.y + question.height);
    }
    const allow = await box(page, "gateway-allow");
    const hit = (dy: number) =>
      page.evaluate(([x, y]) => document.elementFromPoint(x!, y!)?.getAttribute("data-testid"), [allow.x + allow.width / 2, allow.y + allow.height / 2 + dy]);
    await page.getByTestId("gateway-allow").scrollIntoViewIfNeeded();
    Object.assign(allow, await box(page, "gateway-allow"));
    expect([await hit(-21), await hit(21)]).toEqual(["gateway-allow", "gateway-allow"]);
  });
});

test.describe("overview: the list and the first screen", () => {
  test("a row leads to its task, and the list stands on the task being read", async ({ page }) => {
    await open(page, "/en/overview/", DESKTOP);
    for (const [task, section] of [["search", "gateway-same-part"], ["stock", "gateway-quiet"]] as const) {
      await page.getByTestId(`gateway-task-${task}`).click();
      await expect(page.getByTestId(section).getByRole("heading")).toBeInViewport();
      const bar = await box(page, "download-gnb");
      expect((await page.getByTestId(section).getByRole("heading").boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height);
      await expect.poll(() => listPicture(page)).toContain(`work-list-waits-${task}`);
      await expect(page.getByTestId(`gateway-task-${task}`)).toHaveAttribute("aria-current", "location");
      await expect(page.getByTestId("gateway-tasks")).toBeInViewport({ ratio: 1 });
    }
    await page.getByTestId("gateway-task-ship").click();
    await expect(page.getByTestId("gateway-left-out")).toBeInViewport({ ratio: 1 });
  });

  for (const locale of LOCALES) {
    test(`1512x900 ${locale}: the report, the files and the waiting task's title are in the first view`, async ({ page }) => {
      await open(page, `/${locale}/overview/`, DESKTOP);
      for (const id of ["gateway-said", "gateway-left-out", "gateway-hero-bar"]) await expect(page.getByTestId(id)).toBeInViewport({ ratio: 1 });
      await expect(page.locator("#gateway-waiting-title")).toBeInViewport({ ratio: 1 });
    });

    test(`${locale}: nothing on the page or its header runs past the window at any width`, async ({ page }) => {
      for (const width of [320, 390, 768, 832, 1024, 1280]) {
        await open(page, `/${locale}/overview/`, { width, height: 900 });
        const past = await page.evaluate(() =>
          [...document.querySelectorAll("main *, [data-testid='download-gnb'] *")]
            .filter((element) => getComputedStyle(element).position !== "absolute" && element.getBoundingClientRect().right > window.innerWidth + 1)
            .map((element) => `${element.tagName} ${element.getAttribute("data-testid") ?? element.className}`),
        );
        expect(past, `${width}`).toEqual([]);
        if (width < 768) continue;
        const [actions, main] = [await box(page, "download-gnb-actions"), await box(page, "gateway-left-out")];
        expect(actions.x + actions.width, `${width}: the header ends past the page's column`).toBeLessThanOrEqual(main.x + main.width + 2);
      }
    });
  }

  test("a piece that fails to load keeps its place and says what it showed", async ({ page }) => {
    await open(page, "/en/overview/", DESKTOP);
    const { height } = await box(page, "gateway-left-out");
    await page.route("**/gateway/work-left-out*.webp", (route) => route.fulfill({ status: 404, body: "" }));
    await page.reload({ waitUntil: "networkidle" });
    await expect(page.getByRole("img", { name: /Left out: the order history page/ })).toBeVisible();
    expect((await box(page, "gateway-left-out")).height).toBeGreaterThan(height * 0.9);
  });

  test("an old link to a removed section lands on the section that holds it now", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    for (const [from, to, section] of [
      ["/en/download/#faq", /\/en\/overview\/#leaves$/, "gateway-leaves"],
      ["/en/overview/#screens", /\/en\/overview\/#ship$/, "gateway-hero"],
      ["/en/overview/#steps", /\/en\/overview\/#search$/, "gateway-same-part"],
    ] as const) {
      await page.goto("about:blank");
      await page.goto(from);
      await expect(page).toHaveURL(to);
      await expect(page.getByTestId(section)).toBeInViewport();
    }
  });
});

test.describe("overview: the map and what follows the tasks", () => {
  test("no name on the map is drawn smaller than 10.5px, at any width", async ({ page }) => {
    /* The app's smallest name on it is 11px; the picture's own width is what the page keeps for it. */
    const smallest = 11;
    await page.goto("/en/overview/");
    const map = page.getByTestId("gateway-same-part-map");
    for (const width of [320, 390, 768, 1024, 1279, 1280, 1512, 2400]) {
      await page.setViewportSize({ width, height: 900 });
      const drawn = await map.evaluate((img: HTMLImageElement) => {
        const source = img.closest("picture")!.querySelector("source")!;
        const shot = window.matchMedia(source.media).matches ? source : img;
        return img.getBoundingClientRect().width / Number(shot.getAttribute("width"));
      });
      expect(drawn * smallest, `${width}px`).toBeGreaterThanOrEqual(10.5);
    }
  });

  test("the list goes with the last task, and what follows starts at the page's edge", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto("/en/overview/");
    const list = page.getByTestId("gateway-tasks");
    const left = (await list.boundingBox())!.x;
    const teach = page.getByTestId("gateway-teach");
    await teach.evaluate((part) => part.scrollIntoView({ block: "start" }));
    await expect.poll(async () => (await list.boundingBox())!.y + (await list.boundingBox())!.height).toBeLessThan((await teach.boundingBox())!.y);
    for (const part of ["gateway-teach", "gateway-leaves", "gateway-closing"]) expect((await page.getByTestId(part).boundingBox())!.x, part).toBe(left);
  });

  test("the line that invites a press stands only while the task waits, and moves nothing", async ({ page }) => {
    await page.setViewportSize(DESKTOP);
    await page.goto("/en/overview/");
    const line = page.getByTestId("gateway-try");
    await expect(line).toBeVisible();
    const next = page.getByTestId("gateway-same-part");
    const offset = () => next.evaluate((part) => part.getBoundingClientRect().top - document.getElementById("refund")!.getBoundingClientRect().top);
    const before = await offset();
    expect((await line.boundingBox())!.y + (await line.boundingBox())!.height).toBeLessThan((await next.boundingBox())!.y);
    await page.getByTestId("gateway-deny").click();
    await expect(line).toBeHidden();
    expect(await offset()).toBe(before);
  });
});
