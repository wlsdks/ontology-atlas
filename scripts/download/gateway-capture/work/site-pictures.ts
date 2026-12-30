import type { Browser, Page } from "@playwright/test";

import { appPage, settle, shoot, type Clip } from "./app-page";
import { SITE_WORK_WINDOWS } from "./readme-windows";
import { SITE_SCREENS } from "./site-screens";
import type { SiteWindow } from "./site-shop";
import { mapGroup, SITE_WINDOWS } from "./site-windows";
import { siteWordsOf, type SiteWords } from "./site-words";
import type { CaptureLocale } from "./words";

/** The pictures of the website's Overview: which window each is cut from, by the app's own elements. */

type Side = "left" | "top" | "right" | "bottom";
type Air = Partial<Record<Side, number>>;
type Cut = (page: Page) => Promise<Clip>;
interface Picture {
  cut: Cut;
  /** What the picture must show whole. */
  shows: (words: SiteWords) => readonly string[];
  /** The language that needs less height takes the rest above its cut, not below it. */
  footStands?: boolean;
  /** The names a canvas draws in the picture, which the page holds as no text. */
  drawn?: (page: Page, clip: Clip) => Promise<readonly string[]>;
}

const id = (name: string) => `[data-testid="${name}"]`;
const row = (state: string) => `${id("work-row")}[data-state="${state}"]`;

async function boxOf(page: Page, selector: string): Promise<Clip> {
  const box = await page.locator(selector).filter({ visible: true }).first().boundingBox();
  if (!box) throw new Error(`the window has no ${selector}`);
  return box;
}

/**
 * From the corner of the first to the foot of the last of the two elements, with `air` around them; `width` and
 * `height` instead of their own where the element runs on past what the picture needs.
 */
const from = (first: string, last = first, air: Air = {}, size: Partial<Pick<Clip, "width" | "height">> = {}): Cut => async (page) => {
  const [a, b] = [await boxOf(page, first), await boxOf(page, last)];
  const { left = 0, top = 0, right = 0, bottom = 0 } = air;
  const [x, y] = [a.x - left, a.y - top];
  return { x, y, width: size.width ?? Math.max(a.x + a.width, b.x + b.width) + right - x, height: size.height ?? b.y + b.height + bottom - y };
};

/** A picture of this size with the middle of `middle` in its own. */
const around = (middle: Cut, width: number, height: number): Cut => async (page) => {
  const box = await middle(page);
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
};

const whole: Cut = async (page) => ({ x: 0, y: 0, ...page.viewportSize()! });

const codeLine = (page: Page, side: "removed" | "added") => boxOf(page, `${id("review-place")} [data-side="${side}"]`);
/** The code as it was: the cited place down to the line that went. */
const codeUpTo = (side: "removed"): Cut => async (page) => {
  const [{ x, y, width }, line] = [await boxOf(page, id("review-place")), await codeLine(page, side)];
  return { x, y, width, height: line.y + line.height - y };
};
/** The code as it is: from the line that came to the place's end. */
const codeFrom = (side: "added"): Cut => async (page) => {
  const [{ x, y, width, height }, line] = [await boxOf(page, id("review-place")), await codeLine(page, side)];
  return { x, y: line.y, width, height: y + height - line.y };
};

/** Payments and its users on the map. */
const mapAround: Cut = async (page) => {
  const { left, right, top, bottom } = await mapGroup(page);
  return { x: left, y: top, width: right - left, height: bottom - top };
};

const mapNames: Picture["drawn"] = async (page, clip) =>
  (await mapGroup(page)).labels.filter((name) => name.x >= clip.x && name.y >= clip.y && name.x + name.width <= clip.x + clip.width && name.y + name.height <= clip.y + clip.height).map(({ text }) => text);

/** What the hexagon board draws above its foot, read from the canvas: it tells no element where its parts stand. */
const hexBoard: Cut = (page) => page.evaluate(([board, tab, foot]) => {
  const canvas = document.querySelector<HTMLCanvasElement>(`${board} canvas`)!;
  const box = canvas.getBoundingClientRect();
  const scale = canvas.width / box.width;
  const [fromX, toY] = [document.querySelector(tab)!.getBoundingClientRect().right - box.left, document.querySelector(foot)!.getBoundingClientRect().top - box.top];
  const [left, width, height] = [Math.ceil(fromX * scale), Math.floor((box.width - fromX) * scale), Math.floor(toY * scale)];
  const { data } = canvas.getContext("2d")!.getImageData(left, 0, width, height);
  let [minX, minY, maxX, maxY] = [width, height, 0, 0];
  for (let y = 0; y < height; y += 1) for (let x = 0; x < width; x += 1) {
    if (data[(y * width + x) * 4]! < 110) continue;
    [minX, minY, maxX, maxY] = [Math.min(minX, x), Math.min(minY, y), Math.max(maxX, x), Math.max(maxY, y)];
  }
  return { x: box.left + (left + minX) / scale, y: box.top + minY / scale, width: (maxX - minX) / scale, height: (maxY - minY) / scale };
}, [id("hex-board-map"), id("topology-index-tab"), id("hex-board-footer")] as const);

/** What each task takes of the computer: the names, their cores and their memory, to the end of the last column. */
const tasksOfComputer: Cut = async (page) => {
  const head = await boxOf(page, id("computer-group"));
  const last = await boxOf(page, `${id("computer-kind")} >> nth=${await page.getByTestId("computer-kind").count() - 1}`);
  const end = await page.locator(id("computer-group")).first().evaluate((group) => {
    const range = document.createRange();
    range.selectNodeContents(group);
    return Math.max(...[...range.getClientRects()].map(({ right }) => right));
  });
  const x = last.x - 6;
  return { x, y: head.y - 8, width: end + 16 - x, height: last.y + last.height + 12 - head.y + 8 };
};

/** The last weeks of the year, from the gap before a week on, so that no day is cut. */
const lastWeeks: Cut = async (page) => {
  const [panel, days] = [await boxOf(page, id("day-grid-scroller")), await boxOf(page, id("day-grid"))];
  const width = 438;
  const lefts = await page.getByRole("gridcell").evaluateAll((cells) => cells.map((cell) => cell.getBoundingClientRect().left));
  const end = panel.x + panel.width + 15;
  const x = Math.max(...lefts.filter((left) => left <= end - width)) - 3;
  return { x, y: days.y - 48, width, height: panel.y + panel.height + 8 - days.y + 48 };
};

const shop = (...names: (Exclude<keyof SiteWords["shop"], "notChecked" | "did">)[]): Picture["shows"] => (words) => names.map((name) => words.shop[name]);
const both = (...texts: string[]): Picture["shows"] => () => texts;
const told = (which: keyof SiteWords["appSays"]): Picture["shows"] => (words) => words.appSays[which];
const usersOfPayments = told("payments");
/** The finished task's row with what it left out, which only a finish nobody has read yet says. */
const unreadFinish: Picture["shows"] = (words) => [words.shop.ship, ...words.appSays.unread];

interface Scene { window: SiteWindow; pictures: Record<string, Picture> }

export const SITE_SCENES: readonly Scene[] = [
  { window: SITE_WORK_WINDOWS.workRunning, pictures: { "work-was": { cut: whole, shows: shop("ship", "shipAsked", "refund", "stock", "search") } } },
  { window: SITE_WORK_WINDOWS.workDone, pictures: {
    work: { cut: whole, shows: (words) => [words.shop.shipAsked, words.shop.shipDone, words.shop.leftOutSeen, words.shop.refund, words.shop.search, ...unreadFinish(words)] },
    "work-list": { cut: from(row("waitingApproval"), row("finished"), { left: 4, right: 5, bottom: 4 }), shows: (words) => [words.shop.refund, words.shop.stock, words.shop.search, ...unreadFinish(words)] },
    "work-says": { cut: from(id("work-came"), undefined, { right: 1, bottom: 1 }), shows: shop("leftOutSeen", "decided") },
    "one-row": { cut: from(row("finished")), shows: unreadFinish },
    one: { cut: from(id("work-changes"), undefined, { right: 1 }), shows: (words) => [words.shop.payments, words.shop.coupons, words.shop.search, "total.mjs", "total.test.mjs", "coupon.mjs", "+7"] },
  } },
  { window: SITE_WORK_WINDOWS.workOverlap, pictures: {
    "two-row": { cut: from(`${id("work-row")}[data-glide="feat-order-search"]`), shows: shop("search") },
    two: { cut: from(id("work-changes"), undefined, { right: 1 }), shows: (words) => [words.shop.payments, words.shop.orders, words.shop.ship, "list.mjs", "shown.mjs"] },
  } },
  { window: SITE_WORK_WINDOWS.newTask, pictures: {
    "p-workStatus": { cut: from(id("work-new-task"), undefined, {}, { width: 996 }), shows: told("newTask") },
  } },
  { window: SITE_WORK_WINDOWS.newTaskNarrow, pictures: {
    "s-workStatus": { cut: from(id("work-new-task")), shows: told("newTask") },
  } },
  { window: SITE_WORK_WINDOWS.review, pictures: {
    "p-changes": { cut: from(id("review-question"), id("review-place"), { left: -1, bottom: 28 }), shows: (words) => ["src/total.mjs", words.reasons[0]![0]] },
  } },
  { window: SITE_WORK_WINDOWS.reviewNarrow, pictures: {
    "review-q": { cut: from(id("review-asked"), id("review-evidence"), { left: 12, top: 14, right: 12, bottom: 8 }), shows: told("reviewAsks") },
    "review-was": { cut: codeUpTo("removed"), shows: both("src/total.mjs", "paid") },
    "review-is": { cut: codeFrom("added"), shows: both("subtotal", "return paid + shipping;") },
  } },
  { window: SITE_WINDOWS.map, pictures: {
    map: { cut: around(mapAround, 680, 640), drawn: mapNames, shows: usersOfPayments },
    "map-s": { cut: around(mapAround, 515, 624), drawn: mapNames, shows: usersOfPayments },
  } },
  { window: SITE_WINDOWS.hex, pictures: { "p-map": { cut: around(hexBoard, 482, 430), shows: () => [] } } },
  { window: SITE_WINDOWS.tickets, pictures: {
    "p-tickets": { cut: from(id("tickets-page"), id("ticket-paper"), { bottom: 13 }, { width: 996 }), shows: shop("ship", "shipAsked", "payments", "coupons") },
  } },
  { window: SITE_WINDOWS.ticketHalves, pictures: {
    "ticket-a": { cut: from(id("ticket-paper"), undefined, {}, { width: 344 }), shows: (words) => words.ticket.doneWhen.map(([text]) => text!) },
    "ticket-b": { cut: async (page) => {
      const paper = await boxOf(page, id("ticket-paper"));
      return { x: paper.x + 344, y: paper.y, width: paper.width - 344, height: 176 };
    }, shows: shop("payments", "coupons") },
  } },
  { window: SITE_WINDOWS.wiki, pictures: {
    "p-library": { cut: from(id("wiki-titles"), `${id("wiki-change")} >> nth=1`, { left: -1, bottom: -6 }, { width: 996 }), shows: (words) => [words.reasons[0]![0], words.reasons[1]![0]] },
  } },
  { window: SITE_WINDOWS.wikiNarrow, pictures: {
    "wiki-s": { cut: from(id("wiki-change"), undefined, { left: 10, right: 10 }), shows: (words) => words.reasons[0]! },
  } },
  { window: SITE_WINDOWS.changes, pictures: {
    "p-git": { cut: from(id("git-bar"), 'section[data-index="1"]', { bottom: 2 }, { width: 996 }), shows: both("total.mjs", "total.test.mjs", "coupon.mjs") },
    "s-git": { cut: from(id("git-band"), id("git-files"), { bottom: 34 }, { width: 350 }), shows: both("total.mjs", "total.test.mjs", "coupon.mjs") },
  } },
  { window: SITE_SCREENS.needsYou, pictures: {
    "p-forYou": { cut: from(id("for-you-work"), id("for-you-person"), { bottom: 20 }, { width: 996 }), shows: (words) => [words.question, words.refundPart] },
    "s-forYou": { cut: from(id("for-you-queue"), `${id("for-you-row")}[data-row-kind="question"]`, { bottom: 12 }), shows: (words) => [words.question] },
  } },
  { window: SITE_SCREENS.ruleVersions, pictures: {
    "p-harness": { cut: from(`${id("harness-section")} h3`, `${id("harness-section")} section >> nth=1`, { left: 12, top: 8, bottom: 8 }, { width: 482 }), shows: both("Opus", "Sonnet", "v3", "v2", "v1") },
  } },
  { window: SITE_SCREENS.accounts, pictures: {
    "p-agents": { cut: from(id("agents-plate-claude-acp")), shows: (words) => [words.work, words.own, "62"] },
    "s-agents": { cut: from(id("agents-plate-claude-acp"), `${id("agents-account")} >> nth=1`, {}, { width: 388 }), shows: (words) => [words.work, words.own, "62"] },
  } },
  { window: SITE_SCREENS.atlasHand, pictures: {
    "p-atlasHand": { footStands: true, cut: from(id("mac-hand-switch-row"), id("mac-hand-picked"), { left: 40, top: 24, bottom: 12 }, { width: 996 }), shows: (words) => [...words.appSays.macHand, words.apps.reminders, words.apps.notes] },
    "s-atlasHand": { cut: from(id("mac-hand-picked"), undefined, { left: 5, top: 16, bottom: 4 }, { width: 312 }), shows: (words) => [words.apps.reminders] },
  } },
  { window: SITE_SCREENS.thisComputer, pictures: {
    "p-thisComputer": { cut: from(id("computer-overview"), id("computer-table"), { bottom: 24 }, { width: 996 }), shows: (words) => ["5.2", "21.0", words.shop.search, "2.4", "2.1", words.shop.stock, "1.2", "1.9"] },
  } },
  { window: SITE_SCREENS.thisComputerNarrow, pictures: {
    "s-thisComputer": { cut: tasksOfComputer, shows: (words) => [words.shop.search, "2.4", "2.1", words.shop.stock, "1.2", "1.9"] },
  } },
  { window: SITE_SCREENS.constellation, pictures: {
    "p-myConstellation": { cut: async (page) => {
      const [panel, year] = [await boxOf(page, id("my-constellation-page")), await boxOf(page, id("day-grid-scroller"))];
      return { x: panel.x, y: panel.y + 44, width: 996, height: year.y + year.height + 22 - panel.y - 44 };
    }, shows: both("171") },
    "s-myConstellation": { cut: lastWeeks, shows: () => [] },
  } },
  { window: SITE_SCREENS.moru, pictures: { moru: { cut: from("[data-agent-dock-surface]", id("agent-undo-changes"), { bottom: 12 }), shows: (words) => [words.asked, words.answered] } } },
  { window: SITE_SCREENS.projects, pictures: { projects: { cut: async (page) => {
    const [cell, last, headline] = [await boxOf(page, id("all-projects-project")), await boxOf(page, `${id("all-projects-project")} >> nth=2`), await boxOf(page, id("all-projects-headline"))];
    return { x: cell.x, y: headline.y - 16, width: Math.floor(last.x + last.width - cell.x), height: cell.y + cell.height + 4 - headline.y + 16 };
  }, shows: both("shop-api", "shop-admin") } } },
];

/**
 * Pictures no page draws, each with its size: the panel under the menu bar is macOS's own, so it is taken in
 * the hidden app (`pnpm walk -- do <walker> panel:open panel:shot:<name>`) and cut to its first card.
 */
export const TAKEN_IN_THE_APP: Readonly<Record<string, readonly [width: number, height: number]>> = { menuBar: [416, 192] };

export const SITE_LOCALES = ["ko", "en"] as const satisfies readonly CaptureLocale[];
export interface SitePicture { name: string; size: readonly [width: number, height: number]; png: Record<CaptureLocale, Buffer> }

async function shootScene(browser: Browser, baseUrl: string, { window, pictures }: Scene): Promise<SitePicture[]> {
  const shots = await Promise.all(SITE_LOCALES.map(async (locale) => {
    const page = await appPage(browser, { baseUrl, locale, scale: 2, window: window.size });
    const words = siteWordsOf(locale);
    if ((await window.open(page, { locale, words })) !== "held") await settle(page);
    return { locale, words, page };
  }));
  const taken: SitePicture[] = [];
  for (const [name, { cut, shows, drawn, footStands = false }] of Object.entries(pictures)) {
    const clips = await Promise.all(shots.map(({ page }) => cut(page)));
    // One size for both languages: the longer one's.
    const [width, height] = [Math.round(Math.max(...clips.map((clip) => clip.width))), Math.round(Math.max(...clips.map((clip) => clip.height)))];
    const png = {} as SitePicture["png"];
    for (const [at, { locale, words, page }] of shots.entries()) {
      const clip = { x: Math.round(clips[at]!.x), y: Math.round(clips[at]!.y + (footStands ? clips[at]!.height - height : 0)), width, height };
      if (clip.x < 0 || clip.y < 0 || clip.x + width > window.size.width || clip.y + height > window.size.height) throw new Error(`${name}.${locale}: the picture reaches past its window: ${JSON.stringify(clip)}`);
      const names = await drawn?.(page, clip);
      const missing = names && shows(words).filter((text) => !names.includes(text));
      if (missing?.length) throw new Error(`${name}.${locale}: the picture does not show "${missing.join('", "')}"; it draws: ${names!.join(", ")}`);
      png[locale] = await shoot(page, `${name}.${locale}`, clip, names ? [] : shows(words), { noneCut: true });
    }
    taken.push({ name, size: [width, height], png });
  }
  await Promise.all(shots.map(({ page }) => page.context().close()));
  return taken;
}

/** Every picture of the Overview from the built app at `baseUrl`, one window after the other in both languages at once. */
export async function* shootSitePictures(browser: Browser, baseUrl: string): AsyncGenerator<SitePicture> {
  for (const scene of SITE_SCENES) yield* await shootScene(browser, baseUrl, scene);
}
