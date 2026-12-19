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

/**
 * Moves to an address and waits until its screen is the one drawn. The router keeps the last screen
 * up while the next one's code loads, and an unmoving last screen reads as settled, so a sweep that
 * measured then would name one route and measure another. A redirect counts as arriving: the wait is
 * for the router to have nothing left to load, not for the address to read `href`. The not-found
 * screen's code arrives after the router is done, so `main` must hold something as well.
 */
export async function visitInApp(page: Page, href: string): Promise<void> {
  await navigateInApp(page, href);
  await page.waitForFunction(
    () => {
      type Router = { state: { status: string; location: { href: string }; resolvedLocation?: { href: string } } };
      const router = (window as unknown as { __TSR_ROUTER__?: Router }).__TSR_ROUTER__;
      if (!router) throw new Error("the page has no router, so no arrival can be seen");
      const { status, location, resolvedLocation } = router.state;
      return status === "idle" && resolvedLocation?.href === location.href && document.querySelector("main")?.firstElementChild != null;
    },
    undefined,
    { polling: "raf", timeout: 30_000 },
  );
}
