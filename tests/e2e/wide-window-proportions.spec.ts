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
/** `--measure-prose`, and the pane under which a question folds into one column (`review-folds.spec.ts`). */
const PROSE_EM = 55 * 0.5957;
const FOLD_REM = 44;
/** The text of Harness's right pane: an item's facts, or a file read as a document. */
const OPENED_FILE = "[data-inspector-body], [data-testid=harness-file-scroll]";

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
const WHY = "A card is charged only for an invoice that was issued, so paying has to know which charge is still open and how much of it is left to take.";
const concept = (n: number, title: string, says: string, related: string[] = []) => ["---", "kind: capability", `uid: 00000000-0000-4000-8000-00000000000${n}`, `title: ${title}`, "domain: domains/billing", `path: ${PAY.path}`, ...related, "---", "", `# ${title}`, "", `${says} (\`${PAY.path}:L1-L3\`)`, ""].join("\n");

/** Two questions: a paragraph over more code than a window holds, and a sentence over four lines. */
async function openReview(page: Page, look: Look): Promise<Set<string>> {
  const read = new Set<string>();
  const locale = look.locale ?? "ko";
  await prepare(page, look);
  await installMapCheckBridge(page, { docs: { "capabilities/pay.md": concept(1, "Pay an invoice", SAYS.pay!, ["dependencies: [capabilities/bill]", `relation_notes: { capabilities/bill: "${WHY}" }`]), "capabilities/bill.md": concept(2, "Bill a customer", SAYS.bill!) } });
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
  await expect(page.getByTestId("review-document").locator("article")).toBeVisible();
  await waitFrames(page, 3);
  return page.evaluate(() => {
    const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const box = (id: string) => { const { left, top, right, bottom, width, height } = at(id).getBoundingClientRect(); return { left, top, right, bottom, width, height }; };
    const main = at("app-shell-body-slot");
    const says = at("review-document").querySelector("article p")!;
    return {
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize), scrolls: main.scrollHeight - main.clientHeight,
      measure: says.getBoundingClientRect().width / parseFloat(getComputedStyle(says).fontSize),
      list: box("review-list"), pane: box("review-pane-scroll"), asked: box("review-asked"), right: box("review-still-right"), code: box("review-code"), document: box("review-document"),
      column: at("review-document").querySelector("article")!.getBoundingClientRect().width, sheetEnd: main.getBoundingClientRect().right,
      textLeft: says.getBoundingClientRect().left,
    };
  });
}

/** The list, then the question over its code, and the document under both. */
function expectReview({ rem, scrolls, measure, list, pane, asked, right, code, document, column, textLeft }: Awaited<ReturnType<typeof readReview>>) {
  expect.soft(measure, "one line of the document").toBeLessThanOrEqual(PROSE_EM + 0.1);
  expect.soft(list.right, "the list stands left of the question").toBeLessThan(pane.left);
  expect.soft(list.width).toBeLessThanOrEqual(19 * rem + 1);
  expect.soft(code.bottom, "the code box ends in the window").toBeLessThanOrEqual(pane.bottom);
  expect.soft(document.top, "the document follows the code").toBeGreaterThanOrEqual(code.bottom);
  expect.soft(scrolls, "the page does not scroll, its two parts do").toBeLessThanOrEqual(0);
  if (pane.width < FOLD_REM * rem) return;
  expect.soft(textLeft, "the document starts under its question").toBeCloseTo(asked.left, 0);
  expect.soft(column, "the document column").toBeLessThanOrEqual(PROSE_EM * rem + 81);
  expect.soft(right.left, "the answers stand right of the question").toBeGreaterThan(asked.right);
  expect.soft(code.top, "the code stands under both").toBeGreaterThan(right.bottom);
}

for (const look of LOOKS) {
  test(`Review sets the question over its code and the document under it in ${look.name}`, async ({ page }) => {
    await openReview(page, look);
    const scroller = page.getByTestId("review-code").getByRole("region");
    const readCode = () => scroller.evaluate((element) => ({ hidden: element.scrollHeight - element.clientHeight, mask: getComputedStyle(element).maskImage }));
    const short = await readReview(page);
    expectReview(short);
    const boxes = [await readCode()];
    expect(boxes[0]!.hidden, "a box is as high as short code").toBeLessThanOrEqual(1);
    await page.getByTestId("review-list").press("ArrowDown");
    await expect(page.getByRole("option", { selected: true })).toHaveAttribute("aria-posinset", "2");
    await expect(page.getByTestId("review-code").locator('[data-side="removed"]').first()).toBeVisible();
    const long = await readReview(page);
    expectReview(long);
    await expect(page.getByTestId("review-relations").getByRole("definition"), "the reason stands after the document").toHaveText(WHY);
    if (look.size === MAC && !look.chat && !look.text) expect(long.sheetEnd - long.document.right, "the map takes the width the document leaves").toBeGreaterThanOrEqual(700);
    boxes.push(await readCode());
    expect(boxes[1]!.hidden, "long code scrolls in its box").toBeGreaterThan(1);
    expect(long.code.height).toBeGreaterThan(short.code.height);
    for (const box of boxes) expect(box.mask, `${box.hidden}px below the box`).toMatch(box.hidden > 1 ? /gradient/ : /none/);

    await page.addStyleTag({ content: FIXED_GUTTER });
    expectReview(await readReview(page));
  });
}

test("the answers of the next question come to their place once, with nothing growing over them", async ({ page }) => {
  const read = await openReview(page, { name: "", size: MAC });
  await expect.poll(() => read.size, "the question a press away is read ahead").toBe(2);
  await waitFrames(page, 3);
  for (const at of [1, 0]) {
    const places = await page.evaluate(async (row) => {
      const seen = new Set<number>();
      document.querySelectorAll<HTMLElement>('[data-testid="review-row"]')[row]!.click();
      for (let frame = 0; frame < 30; frame++) {
        await new Promise(requestAnimationFrame);
        if (frame > 0) seen.add(Math.round(document.querySelector('[data-testid="review-still-right"]')!.getBoundingClientRect().top));
      }
      return [...seen];
    }, at);
    expect(places, `row ${at}`).toHaveLength(1);
  }
});

test("the keyboard goes from the list to the question, its answers, its code and then the document", async ({ page }) => {
  await openReview(page, { name: "", size: MAC });
  await page.getByTestId("review-list").focus();
  const order: string[] = [];
  for (let at = 0; at < 14 && order.at(-1) !== "review-document"; at++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => (document.activeElement!.closest('[data-testid="review-code"], [data-testid="review-document"]') as HTMLElement | null)?.dataset.testid ?? (document.activeElement as HTMLElement).dataset.testid ?? ""));
  }
  expect(order.filter((id) => id.startsWith("review-"))).toEqual(["review-still-right", "review-wrong", "review-skip", "review-code", "review-document"]);

  await page.getByTestId("review-list").focus();
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await expect(page.getByTestId("review-asked")).toBeFocused();
  await expect(page.getByTestId("review-asked")).toContainText("Pay an invoice");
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
        await expect(page.getByTestId("harness-detail-pane").locator(OPENED_FILE)).toBeVisible({ timeout: 30_000 });
        if (gutter === "fixed") await page.addStyleTag({ content: FIXED_GUTTER });
        await waitFrames(page, 3);
        const { rem, panes, list, panel, prose } = await page.evaluate((opened) => {
          const width = (selector: string) => document.querySelector(selector)!.getBoundingClientRect().width;
          return {
            rem: parseFloat(getComputedStyle(document.documentElement).fontSize), panes: width("[data-harness-panes]"), list: width("[data-harness-pane=list]"), panel: width("[data-harness-pane=inspector]"),
            prose: Math.max(...[...document.querySelector(opened)!.querySelectorAll("p, dl, ul")].map((element) => element.getBoundingClientRect().width)),
          };
        }, OPENED_FILE);
        const where = `${view}, ${gutter} gutter`;
        expect(list, `${where}: the list`).toBeLessThanOrEqual(52.5 * rem + 1);
        expect(panel / panes, `${where}: the panel's share`).toBeGreaterThanOrEqual(0.399);
        expect(prose, `${where}: the panel's prose`).toBeLessThanOrEqual((view === "context" ? 42.5 : 40) * rem + 1);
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
