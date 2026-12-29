import type { Browser, Page } from "@playwright/test";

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

/** The part of the window in `clip`, once each of `promised` is seen whole inside it. */
export async function shoot(page: Page, name: string, clip: Clip, promised: readonly string[]): Promise<Buffer> {
  const seen = await page.evaluate(({ x, y, width, height }) => {
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    const parts: string[] = [];
    for (let text = walker.nextNode(); text; text = walker.nextNode()) {
      const holder = text.parentElement!;
      const range = document.createRange();
      range.selectNodeContents(text);
      // A line that ends in an ellipsis runs on under its own edge.
      const boxes = [...(getComputedStyle(holder).textOverflow === "ellipsis" ? holder : range).getClientRects()].filter((box) => box.width > 0 && box.height > 0);
      const isWhole = boxes.length > 0 && boxes.every((box) => box.left >= x && box.right <= x + width && box.top >= y && box.bottom <= y + height);
      if (isWhole && holder.checkVisibility()) parts.push(text.textContent!);
    }
    return parts.join(" ").replace(/\s+/g, " ");
  }, clip);
  for (const text of promised) if (!seen.includes(text)) throw new Error(`${name}: the picture does not show "${text}"; it shows: ${seen}`);
  return page.screenshot({ clip });
}
