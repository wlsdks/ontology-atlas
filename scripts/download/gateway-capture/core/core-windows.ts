import type { Browser, Page } from "@playwright/test";

import type { Box } from "../../../../src/views/download/lib/play/moments";
import { fakeOperations } from "../../../../tests/e2e/fake-operations";
import { installHarnessRuntime } from "../../../../tests/e2e/harness-tab-fixture";
import { openMapOnApp } from "../../../../tests/e2e/map/open-map-on-app";
import { openTimeline } from "../../../../tests/e2e/monitor-timeline-fixture";
import { countedOver, ticketFakes } from "../../../../tests/e2e/tickets/ticket-fakes";
import { REPO_ROOT } from "../../../../tests/e2e/work-status-bridge";
import { buildOutputAnswers } from "../../../../tests/helpers/build-output-answers";
import { cutLonePart } from "../story/lone-part";
import { storyWordsOf } from "../story/story-words";
import { navigateInApp, openFolderFromFirstRun } from "../work/app-fixtures";
import { appPage, settle, speakOf } from "../work/app-page";
import { SHOP_ROOT } from "../work/shop-work";
import { installShop, shopNotes } from "../work/site-shop";
import type { CaptureLocale } from "../work/words";
import { coreWordsOf, shopSessions, shopTicket, TICKET } from "./core-shop";

/** Brings the app to four of the parts the download page shows, and cuts each out of its window twice: whole, and without what comes in on the page. */

export interface Shooting { browser: Browser; baseUrl: string; locale: CaptureLocale }
export type Form = "wide" | "phone";
export const FORMS: Record<Form, { width: number; scale: number }> = { wide: { width: 900, scale: 2 }, phone: { width: 358, scale: 3 } };
const WINDOW = { width: 1240, height: 1300 };
export interface Shot { before: Buffer; done: Buffer; /** The part of both the page shows. */ shows: Box; ground: string; pieces: Record<string, Box> }

interface Scene {
  open: (shooting: Shooting, form: Form) => Promise<Page>;
  part: Record<Form, string>;
  /** Wider than the form where only an inner part of it is shown. */
  width?: Partial<Record<Form, number>>;
  styles?: Partial<Record<Form, string>>;
  /** What comes in on the page, by name; an element in several groups of one name makes one piece. */
  pieces: Readonly<Record<string, { in: string; /** Pixels around it that belong to it. */ grow?: readonly [x: number, top: number, bottom?: number] }>>;
  /** Hidden before; the pieces themselves by default. */
  hides?: string;
  /** The app's own sign for what is not so yet, put where a piece shows that it is. */
  unmet?: { from: string; at: string };
  /** What the page shows: an element of the part whole, or from the part's top to an element's foot. */
  shows?: Partial<Record<Form, { whole: string } | { to: string; air: number }>>;
}

const windowOf = ({ browser, baseUrl, locale }: Shooting, form: Form): Promise<Page> => appPage(browser, { baseUrl, locale, scale: FORMS[form].scale, window: WINDOW });
const PAPER = '[data-testid="ticket-paper"]';
const PROMISES = `${PAPER} div:has(> h3 + span) + ul > li`;
const KEPT = `${PAPER} div:has(> h3 + span) ~ .border-t li`;
const PLACE = `${PAPER} .ticket-places li`;

const SILENT = '[data-testid="harness-detail-pane"] p[class*="amber"], [data-testid="harness-detail-pane"] p[class*="warning"]';
const FLAGGED = '[data-testid="harness-items"] [class*="amber"]';

export const SCENES = {
  tickets: {
    open: async (shooting, form) => {
      const { locale } = shooting;
      const page = await windowOf(shooting, form);
      await installShop(page, locale);
      await fakeOperations(page, ticketFakes(countedOver(shopTicket(coreWordsOf(locale)), shopNotes(locale))).fakes);
      await openMapOnApp(page, `/${locale}/topology/?guides=off`);
      await navigateInApp(page, `/${locale}/tickets/?ticket=${TICKET}`);
      await page.getByTestId("ticket-open").waitFor();
      await settle(page);
      return page;
    },
    part: { wide: '[data-testid="tickets-page"]', phone: '[data-testid="tickets-page"]' },
    width: { phone: 406 },
    styles: { phone: ".ticket-place { grid-template-columns: minmax(0, 1fr) auto !important } .ticket-place > :nth-child(n+3) { display: none !important }" },
    pieces: {
      standing: { in: '[data-testid="ticket-standing"]', grow: [4, 2] },
      first: { in: `${PROMISES}:nth-child(1)` },
      second: { in: `${PROMISES}:nth-child(2)` },
      count: { in: `${PAPER} h3 + span` },
      kept: { in: KEPT },
      planned: { in: `${PLACE}:nth-child(2)` },
      outside: { in: `${PLACE}:nth-child(1)` },
      left: { in: '[data-testid="ticket-left"]', grow: [0, 44] },
    },
    hides: `[data-testid="ticket-standing"], ${PAPER} h3 + span, ${PROMISES}:nth-child(-n+2) > div > .block, ${PLACE}, *:has(> [data-testid="ticket-left"])`,
    unmet: { from: `${PROMISES}:nth-child(3) > :first-child`, at: `${PROMISES}:nth-child(-n+2) > :first-child, ${KEPT} > :first-child` },
    shows: { phone: { whole: PAPER } },
  },
  computer: {
    open: async ({ browser, baseUrl, locale }, form) => {
      // Fifteen minutes are recorded on a clock that runs, so this page is not `appPage`.
      const context = await browser.newContext({ baseURL: baseUrl, deviceScaleFactor: FORMS[form].scale, colorScheme: "dark", reducedMotion: "reduce", timezoneId: "Asia/Seoul", locale: { ko: "ko-KR", en: "en-US" }[locale] });
      const page = await context.newPage();
      page.setDefaultTimeout(30_000);
      speakOf(page, [[REPO_ROOT, SHOP_ROOT]]);
      await openTimeline(page, { samples: shopSessions(coreWordsOf(locale)), locale, ...WINDOW, buildOutput: buildOutputAnswers().somethingToClear });
      await page.waitForTimeout(500);
      return page;
    },
    part: { wide: '[data-testid="computer-list"]', phone: '[data-testid="computer-list"]' },
    styles: {
      phone: `.computer-columns { grid-template: "sign name cores memory" "sign fact cores memory" / 30px minmax(0, 1fr) 40px 52px !important; padding-inline: 14px !important }
        [data-testid="computer-session"] .computer-columns > :last-child { display: none !important }`,
    },
    pieces: {
      cpu: { in: '[data-testid="computer-bar-cores"]' },
      gpu: { in: '[data-testid="computer-bar-gpu"]' },
      memory: { in: '[data-testid="computer-bar-gb"]' },
      disk: { in: '[data-testid="computer-bar-disk"]' },
      chart: { in: '[data-testid="timeline-chart"] > :first-child, [data-testid="timeline-high"]' },
      lanes: { in: '[data-testid="computer-lane"]' },
      waiting: { in: 'button[data-testid="computer-waiting"]' },
      waits: { in: '[data-testid="computer-state"][class*="warning"]' },
    },
    hides: '[data-testid="computer-bar-figure"], [data-testid^="computer-bar-"] > div > span, [data-testid="timeline-canvas"], [data-testid="timeline-high"], [data-testid="computer-lane"] > *, button[data-testid="computer-waiting"], [data-testid="computer-state"][class*="warning"]',
    shows: { wide: { to: '[data-testid="computer-session"]', air: 6 }, phone: { to: '[data-testid="computer-session"]', air: 6 } },
  },
  harness: {
    open: async (shooting, form) => {
      const page = await windowOf(shooting, form);
      await installHarnessRuntime(page);
      await openFolderFromFirstRun(page, shooting.locale);
      await page.goto(`/${shooting.locale}/architecture/?view=guardrails`);
      await page.getByTestId("harness-detail-pane").waitFor();
      await settle(page);
      return page;
    },
    part: { wide: '[data-testid="harness-section"]', phone: '[data-testid="harness-detail-pane"]' },
    styles: { wide: "[data-harness-chain] ~ *, div:has(> [data-harness-chain]) ~ * { display: none !important }" },
    pieces: {
      caller: { in: '[data-harness-chain-node]:nth-child(2)', grow: [0, 20] },
      missing: { in: '[data-harness-chain-node]:nth-child(3)', grow: [0, 20] },
      says: { in: SILENT },
      problems: { in: '[data-testid="harness-problems"]' },
      flagged: { in: FLAGGED },
    },
    shows: { phone: { to: "[data-harness-chain]", air: 12 } },
  },
  constellation: {
    open: async (shooting, form) => {
      const { locale } = shooting;
      const page = await windowOf(shooting, form);
      await installShop(page, locale);
      await openMapOnApp(page, `/${locale}/topology/?guides=off`);
      await navigateInApp(page, `/${locale}/my-constellation/`);
      await page.getByTestId("day-grid").waitFor();
      await settle(page);
      return page;
    },
    part: { wide: '[data-testid="my-constellation-page"] > :last-child', phone: '[data-testid="my-constellation-page"] > :last-child' },
    styles: {
      wide: '[data-testid="ability-shape"] { max-width: 420px !important }',
    },
    pieces: { days: { in: '[data-testid="day-grid"]' }, shape: { in: '[data-testid="ability-shape"] polygon:first-of-type', grow: [5, 5] } },
    hides: '[data-testid="ability-shape"] polygon:nth-of-type(3), [data-testid="ability-shape"] circle',
    shows: { wide: { to: '[data-testid="ability-shape"]', air: 20 }, phone: { to: '[data-testid="ability-shape"]', air: 20 } },
  },
} satisfies Record<string, Scene>;
export type SceneName = keyof typeof SCENES;

const roundOut = ([x, y, width, height]: Box): Box => { const [left, top] = [Math.floor(x), Math.floor(y)]; return [left, top, Math.ceil(x + width) - left, Math.ceil(y + height) - top]; };

/** From the corner of the part that stands alone: the box round everything `selector` finds. */
const boxOf = (page: Page, selector: string): Promise<Box | null> => page.evaluate((asked) => {
  const part = document.querySelector("[data-lone]")!;
  const from = part.getBoundingClientRect();
  const boxes = [...document.querySelectorAll(asked)].filter((each) => part.contains(each) && each.checkVisibility()).map((each) => each.getBoundingClientRect()).filter(({ width, height }) => width > 0 && height > 0);
  if (boxes.length === 0) return null;
  const [left, top] = [Math.min(...boxes.map((box) => box.left)), Math.min(...boxes.map((box) => box.top))];
  return [left - from.left, top - from.top, Math.max(...boxes.map((box) => box.right)) - left, Math.max(...boxes.map((box) => box.bottom)) - top] as const;
}, selector);

export async function shootScene(shooting: Shooting, name: SceneName, form: Form): Promise<Shot> {
  const scene: Scene = SCENES[name];
  const width = scene.width?.[form] ?? FORMS[form].width;
  const words = storyWordsOf(shooting.locale);
  const page = await scene.open(shooting, form);
  const cut = (styles = "") => cutLonePart(page, words, scene.part[form], width, { styles });
  const done = await cut(scene.styles?.[form]);
  const all: Box = [0, 0, Math.round(done.width), Math.floor(done.height)];
  const shown = scene.shows?.[form];
  const inner = shown && (await boxOf(page, "whole" in shown ? shown.whole : shown.to));
  if (shown && !inner) throw new Error(`${name} has nothing to show by`);
  const shows = !shown || !inner ? all : "whole" in shown ? roundOut(inner) : ([0, 0, all[2], Math.min(all[3], Math.ceil(inner[1] + inner[3] + shown.air))] as const);
  const pieces: Record<string, Box> = {};
  for (const [piece, { in: selector, grow: [x, top, bottom = top] = [0, 0] }] of Object.entries(scene.pieces)) {
    const box = await boxOf(page, selector);
    if (!box) continue;
    const [left, over, wide, high] = roundOut([box[0] - x - shows[0], box[1] - top - shows[1], box[2] + 2 * x, box[3] + top + bottom]);
    const [from, head] = [Math.max(0, left), Math.max(0, over)];
    const [to, foot] = [Math.min(shows[2], left + wide), Math.min(shows[3], over + high)];
    if (to > from && foot > head) pieces[piece] = [from, head, to - from, foot - head];
  }
  await page.evaluate(({ unmet, grid }) => {
    if (unmet) {
      const sign = document.querySelector(unmet.from)!;
      for (const each of document.querySelectorAll(unmet.at)) each.replaceWith(sign.cloneNode(true));
    }
    const empty = [...document.querySelectorAll(grid)].map((each) => getComputedStyle(each).backgroundColor);
    const darkest = empty.sort((one, other) => empty.filter((each) => each === other).length - empty.filter((each) => each === one).length)[0];
    if (darkest) document.querySelectorAll<HTMLElement>(grid).forEach((each) => each.style.setProperty("background-color", darkest, "important"));
  }, { unmet: scene.unmet, grid: '[data-testid="day-grid"] [data-day]' });
  const hides = scene.hides ?? Object.values(scene.pieces).map((each) => each.in).join(", ");
  const before = await cut(`[data-lone] :is(${hides}), [data-lone] :is(${hides}) * { visibility: hidden !important }`);
  await page.context().close();
  return { before: before.png, done: done.png, shows, ground: done.ground, pieces };
}
