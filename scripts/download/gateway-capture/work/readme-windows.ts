import type { Browser, Page } from "@playwright/test";

import { installMapCheckBridge, installWorkStatusBridge, navigateInApp, openFolderFromFirstRun, PAY, VAULT_ROOT, workRows } from "./app-fixtures";
import { appPage, CAPTURED_AT, settle, shoot, speakOf } from "./app-page";
import { SHOP_ROOT, shopWork } from "./shop-work";
import { finishFades, offerHand, type SiteShot, type SiteWindow } from "./site-shop";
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
  await installWorkStatusBridge(page, work.rows, work.activity, { ...work.options, over: true });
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

const NEW_WORKTREE = { width: 1057, height: 640 };

/** The window in which a person says what the next worktree is for: `task`. */
async function openNewWorktree(page: Page, { locale, words }: SiteShot, task: string, standIn = async () => {}): Promise<"held"> {
  await installShopFolder(page, { locale, words: wordsOf(locale) });
  await openTask(page, { locale, words: wordsOf(locale) }, words.shop.ship);
  await standIn();
  await page.getByTestId("work-new").click();
  await page.keyboard.type(task);
  await page.waitForTimeout(700);
  await finishFades(page);
  return "held";
}

/** Has each new worktree start from the shop's own `main`, whose line tells no fetch. */
const startFromMain = (page: Page) => page.evaluate(() => {
  type Invoke = (command: string, ...more: unknown[]) => Promise<unknown>;
  const shell = (window as unknown as { __TAURI_INTERNALS__: { invoke: Invoke } }).__TAURI_INTERNALS__;
  const below = shell.invoke.bind(shell);
  shell.invoke = async (command, ...more) => {
    const answer = await below(command, ...more);
    return command === "started_work_preview" ? { ...(answer as object), from: { ...(answer as { from: object }).from, name: "main", isRemote: false, fetchedAt: null } } : answer;
  };
});

/**
 * The same dialog in a window a phone's picture is as wide as. A shorter task and base stand whole in its narrow
 * tile; the tasks behind it need a wide window to be opened from.
 */
const openNarrowWorktree: SiteWindow["open"] = async (page, shot) => {
  const narrow = page.viewportSize()!;
  await page.setViewportSize(NEW_WORKTREE);
  await openNewWorktree(page, shot, shot.words.newTaskShort, () => startFromMain(page));
  await page.setViewportSize(narrow);
  await page.waitForTimeout(700);
  const isBranchCut = await page.getByTestId("work-box-branch-field").evaluate((field) => field.scrollWidth > field.clientWidth);
  if (isBranchCut) throw new Error(`the narrow dialog cuts the branch of "${shot.words.newTaskShort}"`);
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
  newWorktree: { size: NEW_WORKTREE, open: (page, shot) => openNewWorktree(page, shot, shot.words.newTask) },
  newWorktreeNarrow: { size: { width: 490, height: 640 }, open: openNarrowWorktree },
  review: { size: { width: 1365, height: 760 }, open: openSiteReview },
  /** So narrow that the English question breaks into lines a phone has room for. */
  reviewAsk: { size: { width: 800, height: 860 }, open: openSiteReview },
  /** Narrower, so that each half of the code is as wide as a phone. */
  reviewHalves: { size: { width: 1336, height: 860 }, open: openSiteReview },
} satisfies Record<string, SiteWindow>;
