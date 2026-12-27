import type { Browser, Locator, Page } from "@playwright/test";

import { openWorkStatus, workRows } from "./app-fixtures";
import { appPage, CAPTURED_AT, settle, shoot, type Clip } from "./app-page";
import { OPEN_TASKS, shopWork, TASKS, type Answer, type ShopTask } from "./shop-work";
import type { CaptureLocale, CaptureWords } from "./words";

/** The page draws the pieces up to 1.6 times their size, and a 2x screen wants twice that. */
const PIECE_SCALE = 4;
const WITH_LIST = { width: 1440, height: 900 };
const PANES = { width: 920, height: 720 };
const LOW_PANES = { width: 920, height: 610 };
const PHONE_PANES = { width: 480, height: 720 };
const LOW_PHONE_PANES = { width: 480, height: 620 };

const LIST: Clip = { x: 64, y: 44, width: 247, height: 264 };
const SAID: Clip = { x: 88, y: 64, width: 430, height: 182 };
const SAID_NARROW: Clip = { x: 88, y: 64, width: 368, height: 182 };
const REPORT: Clip = { x: 541, y: 44, width: 379, height: 188 };
const SAME_PART: Clip = { x: 541, y: 44, width: 379, height: 202 };
const ASK: Clip = { x: 336, y: 322, width: 560, height: 146 };
const ASK_NARROW: Clip = { x: 88, y: 292, width: 368, height: 186 };
const RUNS: Clip = { x: 336, y: 428, width: 560, height: 38 };
const RUNS_NARROW: Clip = { x: 88, y: 432, width: 368, height: 44 };
const REFUSED: Clip = { x: 336, y: 250, width: 560, height: 64 };
const refusedNarrow = (locale: CaptureLocale): Clip => ({ x: 88, y: 272, width: 368, height: locale === "en" ? 82 : 64 });

const STOCK_ASKED: Clip = { x: 336, y: 64, width: 560, height: 88 };
const STOCK_RUNS: Clip = { x: 336, y: 538, width: 560, height: 38 };
const stockAskedNarrow = (locale: CaptureLocale): Clip => ({ x: 88, y: 64, width: 368, height: locale === "en" ? 112 : 90 });

/** A place in a piece, as fractions of its width and height. */
export interface Spot { left: number; top: number; width: number; height: number }

export interface WorkPieces {
  pictures: Record<string, Buffer>;
  /** The size in CSS pixels each piece was cut at. */
  sizes: Record<string, { width: number; height: number }>;
  /** Where each task's row stands in the list, by answer and by the row that is open. */
  rows: Record<Answer, Record<(typeof OPEN_TASKS)[number], Record<ShopTask, Spot>>>;
  /** Where the two answers stand in the question, on a wide and on a narrow page. */
  answers: Record<"wide" | "narrow", { allow: Spot; deny: Spot }>;
}

async function spotIn(locator: Locator, clip: Clip): Promise<Spot> {
  const box = (await locator.boundingBox())!;
  const part = (value: number, of: number) => Math.round((value / of) * 10_000) / 10_000;
  const spot = { left: part(box.x - clip.x, clip.width), top: part(box.y - clip.y, clip.height), width: part(box.width, clip.width), height: part(box.height, clip.height) };
  if (spot.left < 0 || spot.top < 0 || spot.left + spot.width > 1.001 || spot.top + spot.height > 1.001) throw new Error(`a pressed place leaves its picture: ${JSON.stringify({ box, clip })}`);
  return spot;
}

/** Opens the panes of one task in a window too narrow for the list, its result open or folded. */
async function openPanes(page: Page, name: string, window: { width: number; height: number }, result: "open" | "folded") {
  await page.setViewportSize({ ...WITH_LIST, height: window.height });
  await workRows(page).filter({ hasText: name }).getByRole("button").first().click();
  await page.setViewportSize(window);
  await settle(page);
  await holdResult(page, result);
}

async function holdResult(page: Page, result: "open" | "folded") {
  const toggle = page.getByTestId("work-panel-result");
  if (((await toggle.getAttribute("aria-expanded")) === "true") !== (result === "open")) await toggle.click();
  await settle(page);
}

/** Opens the finished task and waits until its row counts as read: it then names the lines it changed instead of its report. */
async function readReport(page: Page, name: string) {
  const row = workRows(page).filter({ hasText: name });
  await row.getByRole("button").first().click();
  await row.filter({ hasText: "+7" }).waitFor();
}

/** Every piece the Overview shows of the four tasks, cut from the app while `answer` is given. */
export async function shootAnswer(browser: Browser, { baseUrl, locale, words, answer }: { baseUrl: string; locale: CaptureLocale; words: CaptureWords["shop"]; answer: Answer }): Promise<Pick<WorkPieces, "pictures" | "sizes"> & { rows: WorkPieces["rows"][Answer]; answers: WorkPieces["answers"] | null }> {
  const page = await appPage(browser, { baseUrl, locale, scale: PIECE_SCALE, window: WITH_LIST });
  const work = shopWork(locale, words, answer, CAPTURED_AT);
  await openWorkStatus(page, work.rows, work.activity, { ...work.options, ...WITH_LIST, locale });
  const pieces: Pick<WorkPieces, "pictures" | "sizes"> = { pictures: {}, sizes: {} };
  const cut = async (name: string, clip: Clip, promised: readonly string[]) => {
    pieces.pictures[name] = await shoot(page, `${name}.${locale}`, clip, promised);
    pieces.sizes[name] = { width: clip.width, height: clip.height };
  };

  await readReport(page, words.ship);
  const rows = {} as WorkPieces["rows"][Answer];
  for (const at of OPEN_TASKS) {
    await workRows(page).filter({ hasText: words[at] }).getByRole("button").first().click();
    await settle(page);
    const spots = {} as Record<ShopTask, Spot>;
    for (const task of TASKS) spots[task] = await spotIn(workRows(page).filter({ hasText: words[task] }), LIST);
    rows[at] = spots;
    await cut(`work-list-${answer}-${at}`, LIST, TASKS.map((task) => words[task]));
  }

  if (answer === "waits") {
    await openPanes(page, words.ship, PANES, "open");
    await cut("work-said", SAID, [words.shipAsked, words.shipDone, "total.mjs", "pnpm test"]);
    await cut("work-left-out", REPORT, [words.leftOutSeen, "history.mjs", ...words.notChecked]);
    await page.setViewportSize(PHONE_PANES);
    await settle(page);
    await holdResult(page, "folded");
    await cut("work-said-narrow", SAID_NARROW, [words.shipAsked, words.shipDone, "total.mjs"]);
    await openPanes(page, words.search, PANES, "open");
    await cut("work-same-part", SAME_PART, [words.orders, words.payments, "list.mjs", "total.mjs", words.ship]);
    await openPanes(page, words.stock, PANES, "folded");
    await cut("work-stock-asked", STOCK_ASKED, [words.stockAsked, words.stockBegins]);
    await cut("work-stock-runs", STOCK_RUNS, ["rg -n stock src"]);
    await page.setViewportSize(LOW_PHONE_PANES);
    await settle(page);
    await cut("work-stock-asked-narrow", stockAskedNarrow(locale), [words.stockAsked, words.stockBegins]);
    await cut("work-stock-runs-narrow", RUNS_NARROW, ["rg -n stock src"]);
  }

  await openPanes(page, words.refund, LOW_PANES, "folded");
  const allow = page.getByTestId("work-ask-allow");
  const deny = page.getByTestId("work-ask-deny");
  if (answer === "waits") {
    await cut("work-ask", ASK, ["node scripts/send-mail.mjs refund --to test@shop.example", words.refundWhy, await allow.innerText(), await deny.innerText()]);
    const wide = { allow: await spotIn(allow, ASK), deny: await spotIn(deny, ASK) };
    await page.setViewportSize(LOW_PHONE_PANES);
    await settle(page);
    await cut("work-ask-narrow", ASK_NARROW, [words.refundWhy, await allow.innerText(), await deny.innerText()]);
    const narrow = { allow: await spotIn(allow, ASK_NARROW), deny: await spotIn(deny, ASK_NARROW) };
    await page.context().close();
    return { ...pieces, rows, answers: { wide, narrow } };
  }
  const runs = answer === "allowed" ? "node scripts/send-mail.mjs" : "pnpm vitest run src/mail";
  await cut(`work-runs-${answer}`, RUNS, [runs]);
  if (answer === "denied") await cut("work-refused", REFUSED, [words.refundRefused]);
  await page.setViewportSize(LOW_PHONE_PANES);
  await settle(page);
  await cut(`work-runs-${answer}-narrow`, RUNS_NARROW, [runs]);
  if (answer === "denied") await cut("work-refused-narrow", refusedNarrow(locale), [words.refundRefused]);
  await page.context().close();
  return { ...pieces, rows, answers: null };
}
