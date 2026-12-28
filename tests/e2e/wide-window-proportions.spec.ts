import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { installMapCheckBridge, PAY } from "./automations-map-check-fixture";
import { fakeOperations } from "./fake-operations";
import { installHarnessRuntime, mountHarnessVault } from "./harness-tab-fixture";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";
import { clippedText, setTextSize, SMALLEST_WINDOW, TEXT_SIZES } from "./page-fit";
import { waitFrames } from "./settle";

/**
 * Review and Harness at the two windows people keep open, with the agent's panel shut and open: a line
 * stays short enough to read, an answer stands by its question, and the code or file gets the width left.
 */

const MAC = { width: 1728, height: 1085 };
const EXTERNAL = { width: 1920, height: 1050 };
/** The gutter every page is to share: a cap no window reaches leaves the 40 px floor. */
const FIXED_GUTTER = ":root { --page-max: 99999px !important; }";
/** `--measure-prose`, and the page from which the code stands beside the question. */
const PROSE_EM = 55 * 0.5957;
const BESIDE_REM = 80;

const CHECKS = path.join(import.meta.dirname, "harness/fixtures/checks-path");
const CHECKS_SOURCE = { ".githooks/pre-push": readFileSync(path.join(CHECKS, "pre-push"), "utf8"), ".github/workflows/checks.yml": readFileSync(path.join(CHECKS, "checks.yml"), "utf8") };

interface Look { name: string; size: { width: number; height: number }; chat?: boolean; locale?: string; text?: (typeof TEXT_SIZES)[number] }
const LOOKS: Look[] = [
  { name: "a MacBook window", size: MAC },
  { name: "a MacBook window with the chat", size: MAC, chat: true },
  { name: "an external display", size: EXTERNAL },
  { name: "an external display with the chat", size: EXTERNAL, chat: true },
  { name: "a MacBook window in English", size: MAC, locale: "en" },
  { name: "a MacBook window with larger text", size: MAC, text: "larger" },
  { name: "a 1512 window", size: { width: 1512, height: 900 } },
  { name: "the smallest window", size: SMALLEST_WINDOW },
];

async function prepare(page: Page, { size, chat = false, text }: Look) {
  await page.setViewportSize(size);
  await page.addInitScript((value) => localStorage.setItem("atlas.talk.open", value), chat ? "on" : "off");
  if (text) await setTextSize(page, text);
}

const lines = (count: number) => Array.from({ length: count }, (_, at) => `   step(${at});\n`).join("");
const SAYS: Record<string, string> = {
  pay: "Reads the open folder's part of the repository's Git history by concept and document, and restores one document to an earlier version, so a change to recorded meaning stays inspectable as an ordinary diff. A restore is refused when the older version has another uid or slug, because other documents link to it.",
  bill: "Charges a card.",
};
const concept = (n: number, title: string) => ["---", "kind: capability", `uid: 00000000-0000-4000-8000-00000000000${n}`, `title: ${title}`, "domain: domains/billing", `path: ${PAY.path}`, "---", "", `Charges a card (\`${PAY.path}:L1-L3\`).`, ""].join("\n");

/** Two questions: a paragraph over more code than a window holds, and a sentence over four lines. */
async function openReview(page: Page, look: Look): Promise<Set<string>> {
  const read = new Set<string>();
  const locale = look.locale ?? "ko";
  await prepare(page, look);
  await installMapCheckBridge(page, { docs: { "capabilities/pay.md": concept(1, "Pay an invoice"), "capabilities/bill.md": concept(2, "Bill a customer") } });
  const long = lines(90).replaceAll("\n   ", "\n-  ").replace(/^ /, "-");
  await fakeOperations(page, {
    cited_code: async ({ documents, withLines }) => documents.map(({ document }) => {
      if (withLines) read.add(document);
      const isLong = document.includes("pay");
      const patch = isLong ? `@@ -1,92 +1,2 @@\n export function pay() {\n${long} }\n` : "@@ -1,3 +1,4 @@\n export function bill() {\n-  charge();\n+  reserve();\n+  capture();\n }\n";
      return {
        document, says: withLines ? SAYS[isLong ? "pay" : "bill"]! : null, comparedAt: "2026-12-01T09:00:00.000Z",
        places: [{ path: PAY.path, start: 1, end: isLong ? 92 : 3, pathNow: PAY.path, changed: isLong ? 90 : 1, added: isLong ? 0 : 1, patch: withLines ? patch : null, removedBy: null, refused: false }],
      };
    }),
  });
  await openFolderFromFirstRun(page, locale);
  await navigateInApp(page, `/${locale}/changes/`);
  await expect(page.getByTestId("review-code").locator('[data-side="removed"]').first()).toBeVisible({ timeout: 30_000 });
  return read;
}

async function readReview(page: Page) {
  await waitFrames(page, 3);
  return page.evaluate(() => {
    const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const box = (id: string) => { const { left, top, right, bottom, width, height } = at(id).getBoundingClientRect(); return { left, top, right, bottom, width, height }; };
    const main = at("app-shell-body-slot");
    const says = at("review-says");
    return {
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize), page: main.clientWidth, scrolls: main.scrollHeight - main.clientHeight,
      measure: says.getBoundingClientRect().width / parseFloat(getComputedStyle(says).fontSize),
      asked: box("review-asked"), evidence: at("review-evidence").parentElement!.getBoundingClientRect().bottom, position: box("review-position"), right: box("review-still-right"), code: box("review-code"), window: innerHeight,
    };
  });
}

/** The two layouts, told apart by the page's own width. */
function expectReview({ rem, page, scrolls, measure, asked, evidence, position, right, code, window }: Awaited<ReturnType<typeof readReview>>) {
  expect.soft(measure, "one line of the description").toBeLessThanOrEqual(PROSE_EM + 0.1);
  if (page < BESIDE_REM * rem) {
    expect.soft(right.left, "the answers stand right of the question").toBeGreaterThan(asked.right);
    expect.soft(code.top, "the code stands under both").toBeGreaterThan(right.bottom);
    return;
  }
  expect.soft(Math.round(right.left), "the answers start under the question").toBe(Math.round(asked.left));
  expect.soft(right.width).toBeLessThanOrEqual(19 * rem + 1);
  expect.soft(position.top - evidence, "the counter follows the evidence").toBeLessThanOrEqual(2.5 * rem);
  expect.soft(code.left - asked.right, "the code stands beside them").toBeCloseTo(3 * rem, 0);
  expect.soft(Math.round(code.top)).toBeLessThanOrEqual(Math.round(asked.top));
  expect.soft(code.bottom, "the code box ends in the window").toBeLessThan(window);
  expect.soft(scrolls, "the page does not scroll for its code").toBeLessThanOrEqual(0);
}

for (const look of LOOKS) {
  test(`Review keeps the answers by the question and the code whole in ${look.name}`, async ({ page }) => {
    await openReview(page, look);
    const isBeside = (reading: Awaited<ReturnType<typeof readReview>>) => reading.page >= BESIDE_REM * reading.rem;
    const first = await readReview(page);
    expectReview(first);
    const scroller = page.getByTestId("review-code").getByRole("region");
    const mask = () => scroller.evaluate((element) => getComputedStyle(element).maskImage);
    const hidden = () => scroller.evaluate((element) => element.scrollHeight - element.clientHeight);
    const seen = [first];
    const faded = [{ hidden: await hidden(), mask: await mask() }];
    await page.getByTestId("review-next").click();
    await expect(page.getByTestId("review-position")).toHaveText("2 / 2");
    await expect(page.getByTestId("review-code").locator('[data-side="removed"]').first()).toBeVisible();
    seen.push(await readReview(page));
    faded.push({ hidden: await hidden(), mask: await mask() });
    expectReview(seen[1]!);
    if (isBeside(first)) expect(seen[1]!.code, "short code and long code stand in one box").toEqual(first.code);
    expect(faded.some((box) => box.hidden > 0), "one question holds more code than the box").toBe(true);
    for (const box of faded) expect(box.mask, `${box.hidden}px below the box`).toMatch(box.hidden > 1 ? /gradient/ : /none/);

    await page.addStyleTag({ content: FIXED_GUTTER });
    expectReview(await readReview(page));
  });
}

test("the answers of the next question come to their place once, with nothing growing over them", async ({ page }) => {
  const read = await openReview(page, { name: "", size: MAC });
  await expect.poll(() => read.size, "the question a press away is read ahead").toBe(2);
  await waitFrames(page, 3);
  for (const id of ["review-next", "review-previous"]) {
    const places = await page.evaluate(async (button) => {
      const seen = new Set<number>();
      document.querySelector<HTMLElement>(`[data-testid="${button}"]`)!.click();
      for (let frame = 0; frame < 30; frame++) {
        await new Promise(requestAnimationFrame);
        if (frame > 0) seen.add(Math.round(document.querySelector('[data-testid="review-still-right"]')!.getBoundingClientRect().top));
      }
      return [...seen];
    }, id);
    expect(places, id).toHaveLength(1);
  }
});

test("the keyboard goes from the question to its answers and then to the code beside them", async ({ page }) => {
  await openReview(page, { name: "", size: MAC });
  await page.getByTestId("review-show-whole").or(page.getByTestId("review-question").getByRole("link").first()).first().focus();
  const order: string[] = [];
  for (let at = 0; at < 12 && order.at(-1) !== "code"; at++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => (document.activeElement!.closest('[data-testid="review-code"]') ? "code" : (document.activeElement as HTMLElement).dataset.testid ?? "")));
  }
  expect(order.filter(Boolean)).toEqual(["review-next", "review-still-right", "review-wrong", "review-skip", "code"].flatMap((id) => (id === "review-next" ? ["review-previous", id] : [id])));
});

for (const look of LOOKS) {
  test(`Harness gives the opened file the width its list does not need in ${look.name}`, async ({ page }) => {
    const locale = look.locale ?? "ko";
    await prepare(page, look);
    await installHarnessRuntime(page);
    await mountHarnessVault(page);
    for (const gutter of ["today's", "fixed"]) {
      for (const view of ["guardrails", "context"]) {
        await page.goto(`/${locale}/architecture/?view=${view}`);
        await expect(page.getByTestId("harness-detail-pane").locator("[data-inspector-body]")).toBeVisible({ timeout: 30_000 });
        if (gutter === "fixed") await page.addStyleTag({ content: FIXED_GUTTER });
        await waitFrames(page, 3);
        const { rem, panes, list, panel, prose } = await page.evaluate(() => {
          const width = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().width;
          return {
            rem: parseFloat(getComputedStyle(document.documentElement).fontSize), panes: width("[data-harness-panes]"), list: width("[data-harness-pane=list]"), panel: width("[data-harness-pane=inspector]"),
            prose: Math.max(...[...document.querySelectorAll("[data-inspector-body] :is(p, dl, ul)")].map((element) => element.getBoundingClientRect().width)),
          };
        });
        const where = `${view}, ${gutter} gutter`;
        expect(list, `${where}: the list`).toBeLessThanOrEqual(52.5 * rem + 1);
        expect(panel / panes, `${where}: the panel's share`).toBeGreaterThanOrEqual(0.399);
        expect(prose, `${where}: the panel's prose`).toBeLessThanOrEqual(40 * rem + 1);
        expect(await clippedText(page), where).toEqual([]);
      }
    }
  });

  test(`Hooks and CI keeps a check's mark by its command in ${look.name}`, async ({ page }) => {
    await prepare(page, look);
    await installHarnessRuntime(page, { sourceOverrides: CHECKS_SOURCE });
    await mountHarnessVault(page);
    await page.goto(`/${look.locale ?? "ko"}/architecture/?view=checks`);
    await page.locator('[data-checks-stage="push"]').click();
    const row = page.locator("[role=tabpanel] [data-option-key]").first();
    await expect(row).toBeVisible({ timeout: 30_000 });
    const { rem, room, tracks, widest } = await row.evaluate((element) => {
      const grid = element.closest("[role=tabpanel]")!.querySelector<HTMLElement>('[class*="fit-content(15rem)"]')!;
      const commands = [...grid.querySelectorAll("[data-option-key]")].map((option) => option.children[1]!).filter(Boolean);
      return { rem: parseFloat(getComputedStyle(document.documentElement).fontSize), room: grid.clientWidth, tracks: getComputedStyle(grid).gridTemplateColumns.split(" ").map(parseFloat), widest: Math.max(...commands.map((command) => command.scrollWidth)) };
    });
    expect(tracks[1], "the command's column is as wide as its longest command").toBeLessThanOrEqual(Math.min(48 * rem, widest) + 2);
    expect(tracks[2], "the mark keeps its own room").toBeGreaterThanOrEqual(6 * rem - 1);
    expect(tracks.reduce((sum, track) => sum + track, 0), "nothing passes the list").toBeLessThanOrEqual(room + 1);
  });
}
