import type { Browser, Page } from "@playwright/test";

import { refuseRealWindow } from "./example-only";

export interface Clip { x: number; y: number; width: number; height: number }

/** The moment every picture is taken at, so the same build gives the same words about time. */
export const CAPTURED_AT = Date.parse("2026-12-27T09:00:00Z");

/** A page of the built app in a context of its own, its clock standing still at `CAPTURED_AT`. */
export async function appPage(browser: Browser, { baseUrl, locale, scale, window }: { baseUrl: string; locale: string; scale: number; window: { width: number; height: number } }): Promise<Page> {
  const context = await browser.newContext({
    baseURL: baseUrl, viewport: window, deviceScaleFactor: scale, colorScheme: "dark", reducedMotion: "reduce", timezoneId: "UTC",
    locale: { ko: "ko-KR", en: "en-US" }[locale] ?? locale,
  });
  await context.clock.setFixedTime(new Date(CAPTURED_AT));
  // An open chat would fill a third of the picture.
  await context.addInitScript(() => localStorage.setItem("atlas.talk.open", "off"));
  const page = await context.newPage();
  page.setDefaultTimeout(30_000);
  return page;
}

/**
 * Has every stand-in installed on `page` from here on say the second of each pair for the first: the
 * fixtures name their own folder, file and commit inside the scripts they hand the page.
 */
export function speakOf(page: Page, names: readonly (readonly [from: string, to: string])[]): void {
  const renamed = (text: string) => names.reduce((all, [from, to]) => all.replaceAll(from, to), text);
  const add = page.addInitScript.bind(page);
  page.addInitScript = ((script: unknown, argument?: unknown) =>
    typeof script === "function" ? add(renamed(`(${script.toString()})(${JSON.stringify(argument)})`)) : add(script as string)) as typeof page.addInitScript;
}

/** The pointer rests at the foot of `page`, nothing has moved for half a second, and nothing holds the focus. */
export async function settle(page: Page): Promise<void> {
  const { width, height } = page.viewportSize()!;
  await page.mouse.move(width / 2, height - 4);
  await page.evaluate(async () => {
    const drawn = () => document.body.innerText + [...document.querySelectorAll("button, [data-testid]")].map((each) => { const box = each.getBoundingClientRect(); return `${box.x},${box.y},${box.width}`; }).join();
    const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
    for (let last = drawn(), still = 0; still < 5;) {
      await wait(100);
      const now = drawn();
      still = now === last ? still + 1 : 0;
      last = now;
    }
    // The message box takes the focus as its task opens.
    (document.activeElement as HTMLElement | null)?.blur();
    await wait(300);
  });
}

/** What stands whole in `clip`, and each line its edge runs through. */
function textIn(page: Page, clip: Clip): Promise<{ seen: string; cut: string[] }> {
  return page.evaluate(({ x, y, width, height }) => {
    /** The part of `box` its scrollers let through. */
    const shownOf = (box: DOMRect, holder: Element) => {
      let [left, top, right, bottom] = [box.left, box.top, box.right, box.bottom];
      for (let each: Element | null = holder; each; each = each.parentElement) {
        if (getComputedStyle(each).overflow === "visible") continue;
        const edge = each.getBoundingClientRect();
        [left, top, right, bottom] = [Math.max(left, edge.left), Math.max(top, edge.top), Math.min(right, edge.right), Math.min(bottom, edge.bottom)];
      }
      return { left, top, right, bottom };
    };
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const seen: string[] = [];
    const cut: string[] = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const holder = text.parentElement!;
      if (!text.textContent!.trim() || !holder.checkVisibility({ opacityProperty: true, visibilityProperty: true })) continue;
      const range = document.createRange();
      range.selectNodeContents(text);
      // A line that ends in an ellipsis runs on under its own edge.
      const boxes = [...(getComputedStyle(holder).textOverflow === "ellipsis" && holder.scrollWidth > holder.clientWidth ? holder : range).getClientRects()].filter((box) => box.width > 1 && box.height > 1).map((box) => shownOf(box, holder)).filter((box) => box.right > box.left && box.bottom > box.top);
      const isInside = (box: (typeof boxes)[number]) => box.left >= x && box.right <= x + width && box.top >= y && box.bottom <= y + height;
      const isOutside = (box: (typeof boxes)[number]) => box.left >= x + width || box.right <= x || box.top >= y + height || box.bottom <= y;
      if (boxes.length > 0 && boxes.every(isInside)) seen.push(text.textContent!);
      else if (!boxes.every((box) => isInside(box) || isOutside(box))) cut.push(text.textContent!.trim());
    }
    return { seen: seen.join(" ").replace(/\s+/g, " "), cut };
  }, clip);
}

/**
 * The part of the window in `clip`, once each of `promised` is seen whole inside it. `noneCut` also
 * refuses an edge that runs through a line.
 */
export async function shoot(page: Page, name: string, clip: Clip, promised: readonly string[], { noneCut = false } = {}): Promise<Buffer> {
  await refuseRealWindow(page);
  const { seen, cut } = await textIn(page, clip);
  for (const text of promised) if (!seen.includes(text)) throw new Error(`${name}: the picture does not show "${text}"; it shows: ${seen}`);
  if (noneCut && cut.length > 0) throw new Error(`${name}: the picture's edge cuts "${cut.join('", "')}"`);
  return page.screenshot({ clip });
}
