import type { Browser, Page } from "@playwright/test";

import { installMapCheckBridge, navigateInApp, openFolderFromFirstRun, PAY, VAULT_ROOT } from "./app-fixtures";
import { appPage, settle, shoot, speakOf } from "./app-page";
import { SHOP_MAC, SHOP_ROOT } from "./shop-work";
import { answering, offerHand } from "./site-shop";
import { wordsOf, type CaptureLocale, type CaptureWords } from "./words";

const WINDOW = { width: 1336, height: 860 };
const WHOLE = { x: 0, y: 0, ...WINDOW };
const PRICES = "src/total.mjs";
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

interface ShopShot { locale: CaptureLocale; words: CaptureWords }

async function installShopFolder(page: Page, { words }: ShopShot): Promise<void> {
  speakOf(page, [[VAULT_ROOT, SHOP_ROOT], [PAY.path, PRICES], ["capabilities/pay", "capabilities/free-shipping"], [FIXTURE_SUBJECT, words.review.subject], ["2026-12-10T09:00:00.000Z", "2026-12-27T08:56:00.000Z"]]);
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

async function openReview(page: Page, shot: ShopShot): Promise<void> {
  await installShopFolder(page, shot);
  await offerHand(page);
  await answering(page, { work_status_set_load: null, work_status_this_computer: { ...SHOP_MAC, kind: "read", isMemoryShort: false, ports: null } });
  await openFolderFromFirstRun(page, shot.locale);
  await navigateInApp(page, `/${shot.locale}/changes/`);
  await page.getByTestId("review-place").locator('[data-side="added"]').first().waitFor();
}

/** Review in a window of `size`, on the same description. */
export async function reviewPage(browser: Browser, { baseUrl, locale, scale, size }: { baseUrl: string; locale: CaptureLocale; scale: number; size: { width: number; height: number } }): Promise<Page> {
  const page = await appPage(browser, { baseUrl, locale, scale, window: size });
  await openReview(page, { locale, words: wordsOf(locale) });
  return page;
}

/** The README's picture of Review: the whole window on a description whose code has changed, over the lines that changed. */
export async function shootReviewWindow(browser: Browser, { baseUrl, locale }: { baseUrl: string; locale: CaptureLocale }): Promise<Buffer> {
  const page = await reviewPage(browser, { baseUrl, locale, scale: 2, size: WINDOW });
  await settle(page);
  const { says, title, subject } = wordsOf(locale).review;
  const picture = await shoot(page, `review.${locale}`, WHOLE, [says, title, subject, PRICES, "shop"]);
  await page.context().close();
  return picture;
}
