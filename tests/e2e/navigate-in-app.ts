import type { Page } from "@playwright/test";

/**
 * Moves to an address inside the app without a reload, as a pressed link does, so an opened folder
 * stays open. The router wraps `history.pushState`, so a push made from the page is the router's own
 * navigation; the entry carries the next history index, which the router counts back and forward by.
 */
export async function navigateInApp(page: Page, href: string): Promise<void> {
  await page.evaluate((to) => {
    const index = (window.history.state as { __TSR_index?: number } | null)?.__TSR_index ?? 0;
    const key = Math.random().toString(36).slice(2, 10);
    window.history.pushState({ __TSR_index: index + 1, key, __TSR_key: key }, "", to);
  }, href);
}
