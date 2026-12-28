import type { Browser, Page } from "@playwright/test";

import { installMapCheckBridge, installWorkStatusBridge, navigateInApp, openFolderFromFirstRun, PAY, VAULT_ROOT, workRows } from "./app-fixtures";
import { appPage, CAPTURED_AT, settle, shoot } from "./app-page";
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

/**
 * Has every stand-in installed on `page` from here on speak of the store: the fixtures name their own
 * folder, file and commit inside the scripts they hand the page.
 */
function speakOfTheShop(page: Page) {
  const names: readonly (readonly [string, string])[] = [[VAULT_ROOT, SHOP_ROOT], [PAY.path, PRICES], [FIXTURE_SUBJECT, SUBJECT]];
  const renamed = (text: string) => names.reduce((all, [from, to]) => all.replaceAll(from, to), text);
  const add = page.addInitScript.bind(page);
  page.addInitScript = ((script: unknown, argument?: unknown) =>
    typeof script === "function" ? add(renamed(`(${script.toString()})(${JSON.stringify(argument)})`)) : add(script as string)) as typeof page.addInitScript;
}

async function shopFolder(browser: Browser, { baseUrl, locale, words }: Shot): Promise<Page> {
  const page = await appPage(browser, { baseUrl, locale, scale: 2, window: WINDOW });
  speakOfTheShop(page);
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

/** The whole window on the finished task: the list, the conversation, the report and the changed files. */
async function shootReportWindow(browser: Browser, shot: Shot): Promise<Buffer> {
  const page = await shopFolder(browser, shot);
  const words = shot.words.shop;
  const work = shopWork(shot.locale, words, CAPTURED_AT);
  await installWorkStatusBridge(page, work.rows, work.activity, { ...work.options, over: true });
  await openFolderFromFirstRun(page, shot.locale);
  await navigateInApp(page, `/${shot.locale}/work-status/`);
  await workRows(page).filter({ hasText: words.ship }).getByRole("button").first().click();
  await settle(page);
  const picture = await shoot(page, `work-report.${shot.locale}`, WHOLE, [words.shipAsked, words.shipDone, words.leftOutSeen, words.payments, "coupon.mjs", words.search, "shop"]);
  await page.context().close();
  return picture;
}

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
