import { readFileSync } from "node:fs";
import path from "node:path";

import type { Browser, Page } from "@playwright/test";

import type { AgentChangesOutput, Shows } from "../../../../src/shared/contract/agent-changes";
import type { MeasuredScreen, PhonePicture } from "../../../../src/views/download/lib/phone/screens";
import type { WikiChange } from "../../../../src/shared/contract/wiki";
import { fakeOperations } from "../../../../tests/e2e/fake-operations";
import { DESKTOP_VAULT_ROOT } from "../../../../tests/e2e/desktop-rail-arrival-harness";
import { goToPlace, installGitBridge } from "../../../../tests/e2e/git/git-bridge";
import { answerRepository, recordedChanges } from "../../../../tests/e2e/git/repository-answers";
import { openMapOnApp } from "../../../../tests/e2e/map/open-map-on-app";
import { changesOf, fileOf, requestOf } from "../../../../tests/helpers/agent-changes";
import { TICKET } from "../core/core-shop";
import { cutLonePart } from "../story/lone-part";
import type { Box } from "../story/story-boxes";
import { storyWordsOf } from "../story/story-words";
import { navigateInApp } from "../work/app-fixtures";
import { appPage, CAPTURED_AT, settle, speakOf } from "../work/app-page";
import { SHOP_ROOT } from "../work/shop-work";
import { reviewPage } from "../work/review-window";
import { installShop, shopNotes } from "../work/site-shop";
import type { CaptureLocale } from "../work/words";
import type en from "./phone-words.en.json";

/** Parts of the running app that the phone's Overview shows, each laid out at a phone's width. */

export interface Shooting { browser: Browser; baseUrl: string; locale: CaptureLocale }
type PhoneWords = typeof en;
const wordsOf = (locale: CaptureLocale) => JSON.parse(readFileSync(path.join(import.meta.dirname, `phone-words.${locale}.json`), "utf8")) as PhoneWords;

export const SCALE = 3;
const WIDTH = 358;
const WINDOW = { width: 1440, height: 1300 };
const ago = (minutes: number) => new Date(CAPTURED_AT - minutes * 60_000).toISOString();
const DAY = 24 * 60;

const QUESTION = '[data-testid="git-take-back-question"]';
const SAID = '[data-testid="git-take-back-said"]';
const RETURN = `${SAID} button:not([aria-label])`;

const PRICE = "src/total.mjs";
const SHIPPING = "src/shipping.mjs";
const CHECKOUT = "src/checkout.mjs";
type Told = readonly [change: "same" | "added" | "removed", text: string];
const showsOf = (from: number, lines: readonly Told[]): Shows => {
  let [before, after] = [from, from];
  const rows = lines.map(([change, text]) => ({ kind: "line" as const, line: { change, text, before: change === "added" ? null : before++, after: change === "removed" ? null : after++, cut: null, end: "lf" as const } }));
  const count = (kind: Told[0]) => lines.filter(([change]) => change === kind).length;
  return { kind: "rows", rows, added: count("added"), removed: count("removed"), encoding: "utf8" };
};
/** The line the agent changed, as the question tells it and as the page of the request does. */
const backAt = showsOf(6, [["same", "const paid = sum - coupon;"], ["removed", "const free = sum >= OVER;"], ["added", "const free = paid >= OVER;"]]);
const LINES: Record<string, Shows> = {
  [PRICE]: showsOf(6, [["same", "const paid = sum - coupon;"], ["removed", "const free = paid >= OVER;"], ["added", "const free = sum >= OVER;"]]),
  [CHECKOUT]: showsOf(11, [["same", "const order = cart.read();"], ["same", "order.fee = feeOf(order);"], ["added", "show(order.fee);"]]),
};

function shopChanges({ ticket, other }: PhoneWords, isTaken: boolean): AgentChangesOutput {
  return changesOf(
    [
      requestOf("first", { askedAt: ago(24), lastWorkedAt: ago(3), ticket: { number: TICKET, title: ticket }, taskTitle: ticket, branch: "fix/free-shipping", folder: SHOP_ROOT, files: [fileOf(PRICE, { isTakenBack: isTaken }), fileOf(CHECKOUT)] }),
      requestOf("other", { task: "task-2", askedAt: ago(41), lastWorkedAt: ago(30), agent: "codex", ticket: other, taskTitle: other.title, branch: "feat/find-by-phone", folder: SHOP_ROOT, files: [fileOf("src/orders/list.mjs")] }),
    ],
    isTaken ? [{ id: "back", at: ago(0), folder: SHOP_ROOT, files: [PRICE], requests: ["first"], bringsBack: false, isTakenBack: false }] : [],
  );
}

async function openAgentChanges({ browser, baseUrl, locale }: Shooting): Promise<Page> {
  const page = await appPage(browser, { baseUrl, locale, scale: SCALE, window: WINDOW });
  speakOf(page, [[DESKTOP_VAULT_ROOT, SHOP_ROOT]]);
  await installGitBridge(page, {}, { replaceFixture: true, vaultPick: DESKTOP_VAULT_ROOT, folders: { [DESKTOP_VAULT_ROOT]: shopNotes(locale) } });
  await answerRepository(page, { changes: [recordedChanges("nothing changed")] });
  let isTaken = false;
  await fakeOperations(page, {
    agent_changes: () => shopChanges(wordsOf(locale), isTaken),
    agent_changes_file: ({ path: asked }) => ({ kind: "read", shows: LINES[asked]! }),
    agent_changes_take_back: {
      offer: () => ({
        shown: {
          folders: [{
            folder: SHOP_ROOT, isHere: true,
            files: isTaken
              ? [{ path: PRICE, becomes: { kind: "taken-back", shows: LINES[PRICE]! } }]
              : [{ path: PRICE, becomes: { kind: "taken-back", shows: backAt } }, { path: CHECKOUT, becomes: { kind: "stays", why: { kind: "changed-since", by: [] } } }],
          }],
        },
      }),
      press: () => {
        isTaken = true;
        return [{ kind: "done", did: { folder: SHOP_ROOT, files: 1, moved: [], stagedApart: [], id: "back" } }];
      },
    },
  });
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await page.getByTestId("app-nav-rail-item-git").click();
  await page.getByTestId("git-bar").waitFor();
  await goToPlace(page, "agents");
  await page.getByTestId("changed-lines").first().waitFor();
  return page;
}
async function showLines(page: Page): Promise<void> {
  const question = page.getByTestId("git-take-back-question");
  const file = question.locator(`[data-path="${PRICE}"] button`).first();
  // A question that has just come does not take a press yet.
  await settle(page);
  if ((await file.getAttribute("aria-expanded")) !== "true") await file.click();
  await question.getByTestId("changed-lines").waitFor();
}
async function askBack(shooting: Shooting): Promise<Page> {
  const page = await openAgentChanges(shooting);
  await page.getByTestId("git-take-back").click();
  await showLines(page);
  return page;
}
async function takeBack(shooting: Shooting): Promise<Page> {
  const page = await askBack(shooting);
  await page.getByTestId("git-take-back-go").click();
  await page.getByTestId("git-take-back-said").waitFor();
  return page;
}

async function askAgain(shooting: Shooting): Promise<Page> {
  const page = await takeBack(shooting);
  await page.locator(RETURN).click();
  await showLines(page);
  return page;
}

const SHIPPING_PART = { kind: "concept", slug: "capabilities/shipping-fee" } as const;
async function openWiki({ browser, baseUrl, locale }: Shooting): Promise<Page> {
  const page = await appPage(browser, { baseUrl, locale, scale: SCALE, window: WINDOW });
  const { why, wrong } = wordsOf(locale).wiki;
  const change = ({ title, paragraphs }: (typeof why)[number], letter: string, lines: number, days: number): WikiChange => ({
    commit: letter.repeat(40), committedAt: ago(days * DAY), title, lead: paragraphs[0]!, paragraphs, lines, files: [{ path: SHIPPING, lines }], moreFiles: 0,
  });
  const reasons = [change(why[0]!, "a", 14, 2), change(why[1]!, "b", 9, 23)];
  await installShop(page, locale);
  await fakeOperations(page, {
    wiki_recent: () => ({ kind: "read", recent: [{ part: SHIPPING_PART, change: reasons[0]! }], folders: [], isCut: false }),
    wiki_part: () => ({ kind: "read", lines: 61, filesUnread: 0, reasons, repairs: [change(wrong, "c", 6, 51)], rest: [], restCount: 0, isCut: false }),
    wiki_find: () => ({ kind: "read", found: [] }),
  });
  await openMapOnApp(page, `/${locale}/topology/?guides=off`);
  await navigateInApp(page, `/${locale}/library/`);
  await page.getByTestId("wiki-recent-change").click();
  await page.getByTestId("wiki-change-said").first().waitFor();
  return page;
}

/** `foot` is the element the picture ends with, `presses` what the page lets a finger press. */
interface Screen { open: (shooting: Shooting) => Promise<Page>; part: string; foot?: { at: string; air: number }; presses?: Record<string, string>; styles?: string }
const ASKED = { part: QUESTION, presses: { go: '[data-testid="git-take-back-go"]', cancel: 'button:has(+ [data-testid="git-take-back-go"])' } };
export const PHONE_SCREENS = {
  "git-changed": { open: openAgentChanges, part: '[data-testid="git-agents-page"]', presses: { back: '[data-testid="git-take-back"]' } },
  "git-asked": { open: askBack, ...ASKED },
  "git-back": { open: takeBack, part: '[data-testid="git-agents-page"]' },
  "git-said": { open: takeBack, part: SAID, presses: { bring: RETURN.slice(SAID.length + 1) } },
  "git-again": { open: askAgain, ...ASKED },
  "git-list": { open: openAgentChanges, part: 'div:has(> div > div > [data-testid="git-agents-list"])', foot: { at: '[data-testid="git-agents-list"]', air: 0 } },
  wiki: { open: openWiki, part: '[data-testid="wiki-page"]', foot: { at: '[data-testid="wiki-change"]', air: 28 } },
  review: { open: ({ browser, baseUrl, locale }) => reviewPage(browser, { baseUrl, locale, scale: SCALE, size: WINDOW }), part: 'div:has(> [data-testid="review-pane-scroll"])' },
} satisfies Record<PhonePicture, Screen>;


export async function shootPhoneScreen(shooting: Shooting, name: PhonePicture): Promise<MeasuredScreen & { png: Buffer }> {
  const { open, part, foot, presses = {}, styles }: Screen = PHONE_SCREENS[name];
  const page = await open(shooting);
  await settle(page);
  const { png, height, ground, boxOf } = await cutLonePart(page, storyWordsOf(shooting.locale), part, WIDTH, { styles });
  const last = foot && (await boxOf(foot.at));
  const places: Record<string, Box> = {};
  for (const [press, selector] of Object.entries(presses)) places[press] = (await boxOf(selector)).map(Math.round) as unknown as Box;
  await page.context().close();
  return { png, size: [WIDTH, Math.floor(last ? last[1] + last[3] + foot.air : height)], ground, presses: places };
}
