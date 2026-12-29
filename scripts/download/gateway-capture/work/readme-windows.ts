import type { Browser, Page } from "@playwright/test";

import { installMapCheckBridge, installWorkStatusBridge, navigateInApp, openFolderFromFirstRun, PAY, VAULT_ROOT, workRows } from "./app-fixtures";
import { appPage, CAPTURED_AT, settle, shoot, speakOf } from "./app-page";
import { SHOP_ROOT, shopAccounts, shopWork } from "./shop-work";
import { answerNow, finishFades, offerHand, type SiteShot, type SiteWindow } from "./site-shop";
import { wordsOf, type CaptureLocale, type CaptureWords } from "./words";

const WINDOW = { width: 1336, height: 860 };
const WHOLE = { x: 0, y: 0, ...WINDOW };
const PRICES = "src/total.mjs";
/** What the review fixture calls its own commit; the store has another. */
const FIXTURE_SUBJECT = "feat(billing): charge a card in two steps";
const PATCH = [
  "@@ -4,8 +5,8 @@",
  " export function total(items, coupon = 0) {",
  "   const subtotal = items.reduce((sum, item) => sum + item.price * item.count, 0);",
  "   const paid = subtotal - coupon;",
  "-  const shipping = paid >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;",
  "+  const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;",
  "   return paid + shipping;",
  " }",
  "",
].join("\n");

type ShopShot = Pick<Shot, "locale" | "words">;
interface Shot { baseUrl: string; locale: CaptureLocale; words: CaptureWords }

async function installShopFolder(page: Page, { words }: ShopShot): Promise<void> {
  speakOf(page, [[VAULT_ROOT, SHOP_ROOT], [PAY.path, PRICES], [FIXTURE_SUBJECT, words.review.subject], ["2026-12-10T09:00:00.000Z", "2026-12-27T08:56:00.000Z"]]);
  const { title, says } = words.review;
  const note = (lines: string[]) => ["---", ...lines, "---", ""].join("\n");
  await installMapCheckBridge(page, {
    docs: {
      "domains/billing.md": note(["kind: domain", `title: ${words.shop.payments}`]),
      "capabilities/pay.md": [
        note(["kind: capability", "uid: 00000000-0000-4000-8000-000000000001", `title: ${title}`, "domain: domains/billing", `path: ${PRICES}`]),
        "## Definition", says, "", "## Evidence", `- \`${PRICES}:L4-L9\``, "",
      ].join("\n"),
    },
  });
  await page.addInitScript(({ patch, says, path }) => {
    type Shell = { __TAURI_INTERNALS__: { invoke: (command: string, input?: unknown, options?: unknown) => Promise<unknown> } };
    const shell = (window as unknown as Shell).__TAURI_INTERNALS__;
    const below = shell.invoke.bind(shell);
    shell.invoke = async (command, input, options) => {
      const answer = await below(command, input, options);
      if (command === "git_recheck_diffs") return (answer as object[]).map((each) => ({ ...each, diff: patch }));
      if (command !== "cited_code") return answer;
      return (answer as { says: string | null; places: { patch: string | null }[] }[]).map((each) => ({
        ...each, says: each.says && says, places: each.places.map((place) => ({ ...place, path, patch: place.patch && patch })),
      }));
    };
  }, { patch: PATCH, says, path: PRICES });
}

/** The page on the task named `task`: the list, its conversation, its report if it gave one, and its changed files. */
async function openTask(page: Page, shot: ShopShot, task: string, isShipDone = true): Promise<void> {
  // The app takes a finish as read, and its row says less, once it stood a second in the window in front.
  await page.addInitScript(() => { document.hasFocus = () => false; });
  const work = shopWork(shot.locale, shot.words.shop, CAPTURED_AT, isShipDone);
  const accounts = shopAccounts(shot.locale);
  await installWorkStatusBridge(page, work.rows, work.activity, { ...work.options, accounts, over: true });
  await offerHand(page);
  await openFolderFromFirstRun(page, shot.locale);
  await navigateInApp(page, `/${shot.locale}/work-status/`);
  await workRows(page).filter({ hasText: task }).getByRole("button").first().click();
  // The list tells what the finished task left out a moment after the task itself.
  if (isShipDone) await workRows(page).filter({ hasText: shot.words.shop.ship }).filter({ hasText: /left out|빼놓은 일/ }).waitFor();
}

async function shootReportWindow(browser: Browser, shot: Shot): Promise<Buffer> {
  const { ship, shipAsked, shipDone, leftOutSeen, payments, search } = shot.words.shop;
  const page = await appPage(browser, { ...shot, scale: 2, window: WINDOW });
  await installShopFolder(page, shot);
  await openTask(page, shot, ship);
  await settle(page);
  const picture = await shoot(page, `work-report.${shot.locale}`, WHOLE, [shipAsked, shipDone, leftOutSeen, payments, "coupon.mjs", search, "shop"]);
  await page.context().close();
  return picture;
}

async function openReview(page: Page, shot: ShopShot): Promise<void> {
  await installShopFolder(page, shot);
  await offerHand(page);
  await openFolderFromFirstRun(page, shot.locale);
  await navigateInApp(page, `/${shot.locale}/changes/`);
  await page.getByTestId("review-place").locator('[data-side="added"]').first().waitFor();
}

/** The whole window on a description whose code has changed, over the lines that changed. */
async function shootReviewWindow(browser: Browser, shot: Shot): Promise<Buffer> {
  const page = await appPage(browser, { ...shot, scale: 2, window: WINDOW });
  await openReview(page, shot);
  await settle(page);
  const picture = await shoot(page, `review.${shot.locale}`, WHOLE, [shot.words.review.says, shot.words.review.title, shot.words.review.subject, PRICES, "shop"]);
  await page.context().close();
  return picture;
}

/** The README's two whole windows by file name, as the built app at `baseUrl` shows them. */
export async function shootReadmeWindows(browser: Browser, { baseUrl, locale }: { baseUrl: string; locale: CaptureLocale }): Promise<Record<"work-report" | "review", Buffer>> {
  const shot = { baseUrl, locale, words: wordsOf(locale) };
  const [report, review] = await Promise.all([shootReportWindow(browser, shot), shootReviewWindow(browser, shot)]);
  return { "work-report": report, review };
}

const NEW_TASK = { width: 1344, height: 640 };

/** The screen on which a person says what the next task is. */
async function openNewTask(page: Page, { locale, words }: SiteShot): Promise<"held"> {
  await installShopFolder(page, { locale, words: wordsOf(locale) });
  await openTask(page, { locale, words: wordsOf(locale) }, words.shop.ship);
  // Over the stand-ins of the page that stands, whose own answer names the terminal's account.
  await answerNow(page, { agent_accounts_list: { is: "done", value: { accounts: shopAccounts(locale), chosen: { is: "account", id: "own", isOwn: false } } } });
  await page.getByTestId("work-new").click();
  await page.keyboard.type(words.newTask);
  await page.waitForTimeout(700);
  await finishFades(page);
  return "held";
}

/** The same screen as a narrow window lays it out; the tasks beside it need a wide one to be opened from. */
const openNarrowTask: SiteWindow["open"] = async (page, shot) => {
  const narrow = page.viewportSize()!;
  await page.setViewportSize(NEW_TASK);
  await openNewTask(page, shot);
  await page.setViewportSize(narrow);
  await page.waitForTimeout(700);
  await finishFades(page);
  return "held";
};

const openSiteReview: SiteWindow["open"] = (page, { locale }) => openReview(page, { locale, words: wordsOf(locale) });

/** The windows of the website's Overview over the same four tasks. */
const taskWindow = (task: "ship" | "search", isShipDone = true): SiteWindow => ({
  size: { width: 1336, height: 760 },
  async open(page, { locale, words }) {
    const shot = { locale, words: wordsOf(locale) };
    await installShopFolder(page, shot);
    await openTask(page, shot, words.shop[task], isShipDone);
  },
});
export const SITE_WORK_WINDOWS = {
  workRunning: taskWindow("ship", false),
  workDone: taskWindow("ship"),
  workOverlap: taskWindow("search"),
  newTask: { size: NEW_TASK, open: openNewTask },
  newTaskNarrow: { size: { width: 460, height: 640 }, open: openNarrowTask },
  review: { size: { width: 1365, height: 760 }, open: openSiteReview },
  /** So narrow that the question and the code break into lines a phone has room for. */
  reviewNarrow: { size: { width: 490, height: 900 }, open: openSiteReview },
} satisfies Record<string, SiteWindow>;
