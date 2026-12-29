import { readFileSync } from "node:fs";
import path from "node:path";

import { expect, test, type Page } from "@playwright/test";

import { installMapCheckBridge, PAY } from "./automations-map-check-fixture";
import { fakeOperations } from "./fake-operations";
import { installHarnessRuntime, mountHarnessVault } from "./harness-tab-fixture";
import { navigateInApp } from "./navigate-in-app";
import { openFolderFromFirstRun } from "./open-folder";
import { AREA_GAP, clippedText, setTextSize, SMALLEST_WINDOW, TEXT_SIZES } from "./page-fit";
import { waitFrames } from "./settle";

/**
 * Review and Harness at the two windows people keep open, with the agent's panel shut and open: a line
 * stays short enough to read, an answer stands by its question, and the code or file gets the width left.
 */

const MAC = { width: 1728, height: 1085 };
const EXTERNAL = { width: 1920, height: 1050 };
/** The gutter every page is to share: a cap no window reaches leaves the 40 px floor. */
const FIXED_GUTTER = ":root { --page-max: 99999px !important; }";
/** `--measure-prose`, and the pane under which a question stands in one column (`review-folds.spec.ts`). */
const PROSE_EM = 55 * 0.5957;
const FOLD_REM = 60;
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
  await expect(page.getByTestId("review-document").locator("article")).toBeAttached();
  await waitFrames(page, 3);
  return page.evaluate(() => {
    const at = (id: string) => document.querySelector<HTMLElement>(`[data-testid="${id}"]`)!;
    const box = (id: string) => { const { left, top, right, bottom, width, height } = at(id).getBoundingClientRect(); return { left, top, right, bottom, width, height }; };
    const main = at("app-shell-body-slot");
    const says = [...document.querySelectorAll<HTMLElement>('[data-testid="review-document"] article p, [data-testid="review-says"]')].find((text) => text.checkVisibility())!;
    return {
      rem: parseFloat(getComputedStyle(document.documentElement).fontSize), scrolls: main.scrollHeight - main.clientHeight,
      measure: (says.getBoundingClientRect().width - 2 * parseFloat(getComputedStyle(says).paddingLeft)) / parseFloat(getComputedStyle(says).fontSize),
      list: box("review-list"), pane: box("review-pane-scroll"), asked: box("review-asked"), right: box("review-still-right"), code: box("review-code"), answers: box("review-answers"), sheetEnd: main.getBoundingClientRect().right,
      textLeft: says.getBoundingClientRect().left + parseFloat(getComputedStyle(says).paddingLeft), textTop: says.getBoundingClientRect().top,
    };
  });
}

/** The list, then the question over its description and its code, with the answers at the foot. */
function expectReview({ rem, scrolls, measure, list, pane, asked, right, code, answers, sheetEnd, textLeft, textTop }: Awaited<ReturnType<typeof readReview>>) {
  expect.soft(measure, "one line of the document").toBeLessThanOrEqual(PROSE_EM + 0.1);
  expect.soft(list.right, "the list stands left of the question").toBeLessThan(pane.left);
  expect.soft(list.width).toBeLessThanOrEqual(19 * rem + 1);
  expect.soft(textLeft, "the description starts under its question").toBeCloseTo(asked.left, 0);
  expect.soft(answers.top, "the answers stand at the foot").toBeCloseTo(pane.bottom, 0);
  expect.soft(right.left, "and start under the question").toBeCloseTo(asked.left, 0);
  expect.soft(scrolls, "the page does not scroll, its parts do").toBeLessThanOrEqual(0);
  if (pane.width < FOLD_REM * rem) {
    expect.soft(code.top, "the code follows the description").toBeGreaterThan(textTop);
    return;
  }
  expect.soft(right.width, "an answer is no wider than it reads").toBeLessThanOrEqual(18.75 * rem + 1);
  expect.soft(code.bottom, "the code ends over the answers").toBeCloseTo(answers.top, 0);
  expect.soft(code.right, "and reaches the edge of the area").toBeCloseTo(sheetEnd - AREA_GAP, 0);
  expect.soft(code.left, "beside the description").toBeGreaterThan(textLeft);
  expect.soft(code.width / pane.width, "seven of its twelve parts").toBeCloseTo(7 / 12, 2);
}

for (const look of LOOKS) {
  test(`Review sets the description beside its code over the answers in ${look.name}`, async ({ page }) => {
    await openReview(page, look);
    const scroller = page.getByTestId("review-code").getByRole("region");
    const hidden = () => scroller.evaluate((element) => element.scrollHeight - element.clientHeight);
    const short = await readReview(page);
    expectReview(short);
    expect(await hidden(), "short code needs no scrolling").toBeLessThanOrEqual(1);
    await page.getByTestId("review-list").press("ArrowDown");
    await expect(page.getByRole("option", { selected: true })).toHaveAttribute("aria-posinset", "2");
    await expect(page.getByTestId("review-code").locator('[data-side="removed"]').first()).toBeAttached();
    const long = await readReview(page);
    expectReview(long);
    expect(long.answers, "the answers stand where they stood").toEqual(short.answers);
    if (long.pane.width >= FOLD_REM * long.rem) {
      await expect(page.getByTestId("review-relations").getByRole("definition"), "the reason stands after the document").toHaveText(WHY);
      expect(await hidden(), "long code scrolls on its own side").toBeGreaterThan(1);
    }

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

test("the keyboard goes from the list to the question, its description, its code and then the answers", async ({ page }) => {
  await openReview(page, { name: "", size: MAC });
  await page.getByTestId("review-list").focus();
  const order: string[] = [];
  for (let at = 0; at < 20 && order.at(-1) !== "review-skip"; at++) {
    await page.keyboard.press("Tab");
    order.push(await page.evaluate(() => (document.activeElement!.closest('[data-testid="review-code"], [data-testid="review-text"]') as HTMLElement | null)?.dataset.testid ?? (document.activeElement as HTMLElement).dataset.testid ?? ""));
  }
  const passed = order.filter((id, at) => id.startsWith("review-") && id !== order[at - 1]);
  expect(passed).toEqual(["review-text", "review-code", "review-still-right", "review-wrong", "review-skip"]);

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

  test(`Hooks and CI gives a command alone no more than its row in ${look.name}`, async ({ page }) => {
    await prepare(page, look);
    await installHarnessRuntime(page, { sourceOverrides: CHECKS_SOURCE });
    await mountHarnessVault(page);
    await page.goto(`/${look.locale ?? "ko"}/architecture/?view=checks`);
    await page.locator('[data-checks-stage="push"]').click();
    const rows = page.locator("[role=tabpanel] [data-option-key]");
    await expect(rows.first()).toBeVisible({ timeout: 30_000 });
    const past = await rows.evaluateAll((all) =>
      all.filter((row) => {
        const edge = row.getBoundingClientRect().right;
        return [...row.children].some((cell) => cell.getBoundingClientRect().right > edge || (cell as HTMLElement).dataset.checksCi !== undefined && cell.scrollWidth > cell.clientWidth + 1);
      }).map((row) => row.textContent),
    );
    expect(past, "where a command runs is cut or passes its row").toEqual([]);
  });
}
