import type { Browser, Page } from "@playwright/test";

import { installMapCheckBridge, installWorkStatusBridge, navigateInApp, openFolderFromFirstRun, PAY, VAULT_ROOT, workRows } from "./app-fixtures";
import { appPage, CAPTURED_AT, settle, shoot, speakOf } from "./app-page";
import { SHOP_ROOT, shopWork } from "./shop-work";
import { wordsOf, type CaptureLocale, type CaptureWords } from "./words";

const WINDOW = { width: 1336, height: 860 };
const WHOLE = { x: 0, y: 0, ...WINDOW };
const PRICES = "src/total.mjs";
const SUBJECT = "fix: count the price before the coupon";
/** What the review fixture calls its own commit; the store has another. */
const FIXTURE_SUBJECT = "feat(billing): charge a card in two steps";
const PATCH = [
  "@@ -4,8 +4,8 @@",
  " export function total(items, coupon = 0) {",
  "   const subtotal = items.reduce((sum, item) => sum + item.price * item.count, 0);",
  "   const paid = subtotal - coupon;",
  "-  const shipping = paid >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;",
  "+  const shipping = subtotal >= FREE_SHIPPING_OVER ? 0 : SHIPPING_FEE;",
  "   return paid + shipping;",
  " }",
  "",
].join("\n");

interface Shot { baseUrl: string; locale: CaptureLocale; words: CaptureWords }

async function shopFolder(browser: Browser, { baseUrl, locale, words }: Shot): Promise<Page> {
  const page = await appPage(browser, { baseUrl, locale, scale: 2, window: WINDOW });
  speakOf(page, [[VAULT_ROOT, SHOP_ROOT], [PAY.path, PRICES], [FIXTURE_SUBJECT, SUBJECT], ["2026-12-10T09:00:00.000Z", "2026-12-27T08:56:00.000Z"]]);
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
  return page;
}

/** The whole window on the task named `task`: the list, its conversation, its report if it gave one, and its changed files. */
async function shootTaskWindow(browser: Browser, shot: Shot, name: string, task: string, promised: readonly string[], { isShipDone = true, height = WINDOW.height } = {}): Promise<Buffer> {
  const page = await shopFolder(browser, shot);
  await page.setViewportSize({ width: WINDOW.width, height });
  const work = shopWork(shot.locale, shot.words.shop, CAPTURED_AT, isShipDone);
  await installWorkStatusBridge(page, work.rows, work.activity, { ...work.options, over: true });
  await openFolderFromFirstRun(page, shot.locale);
  await navigateInApp(page, `/${shot.locale}/work-status/`);
  await workRows(page).filter({ hasText: task }).getByRole("button").first().click();
  // The list tells what the finished task left out a moment after the task itself.
  if (isShipDone) await workRows(page).filter({ hasText: shot.words.shop.ship }).filter({ hasText: /left out|빼놓은 일/ }).waitFor();
  await settle(page);
  const picture = await shoot(page, `${name}.${shot.locale}`, { ...WHOLE, height }, promised);
  await page.context().close();
  return picture;
}

const shootReportWindow = (browser: Browser, shot: Shot) => {
  const { ship, shipAsked, shipDone, leftOutSeen, payments, search } = shot.words.shop;
  return shootTaskWindow(browser, shot, "work-report", ship, [shipAsked, shipDone, leftOutSeen, payments, "coupon.mjs", search, "shop"]);
};

/** The first window of the website, before and after the task ends; lower, for its conversation is short. */
export async function shootFirstWindow(browser: Browser, { baseUrl, locale }: Omit<Shot, "words">): Promise<Record<"work-running" | "work-done", Buffer>> {
  const shot = { baseUrl, locale, words: wordsOf(locale) };
  const { ship, shipAsked, shipDone, leftOutSeen } = shot.words.shop;
  const [running, done] = await Promise.all([
    shootTaskWindow(browser, shot, "work-running", ship, [shipAsked, "pnpm test"], { isShipDone: false, height: 760 }),
    shootTaskWindow(browser, shot, "work-done", ship, [shipAsked, shipDone, leftOutSeen], { height: 760 }),
  ]);
  return { "work-running": running, "work-done": done };
}

/** The task that changed the same part as the finished one, which its list of files says. */
export const shootOverlapWindow = (browser: Browser, { baseUrl, locale }: Omit<Shot, "words">) => {
  const words = wordsOf(locale);
  return shootTaskWindow(browser, { baseUrl, locale, words }, "work-overlap", words.shop.search, [words.shop.searchAsked, words.shop.payments, "list.mjs"]);
};

/** The whole window on a description whose code has changed, over the lines that changed. */
async function shootReviewWindow(browser: Browser, shot: Shot): Promise<Buffer> {
  const page = await shopFolder(browser, shot);
  await openFolderFromFirstRun(page, shot.locale);
  await navigateInApp(page, `/${shot.locale}/changes/`);
  await page.getByTestId("review-place").locator('[data-side="added"]').first().waitFor();
  await settle(page);
  const picture = await shoot(page, `review.${shot.locale}`, WHOLE, [shot.words.review.says, shot.words.review.title, SUBJECT, PRICES, "shop"]);
  await page.context().close();
  return picture;
}

/** The README's two whole windows by file name, as the built app at `baseUrl` shows them. */
export async function shootReadmeWindows(browser: Browser, { baseUrl, locale }: { baseUrl: string; locale: CaptureLocale }): Promise<Record<"work-report" | "review", Buffer>> {
  const shot = { baseUrl, locale, words: wordsOf(locale) };
  const [report, review] = await Promise.all([shootReportWindow(browser, shot), shootReviewWindow(browser, shot)]);
  return { "work-report": report, review };
}
