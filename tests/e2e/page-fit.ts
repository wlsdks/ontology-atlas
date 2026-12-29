import type { Locator, Page } from "@playwright/test";

import { TEXT_SIZE_ROOT_PERCENT, type TextSize } from "../../src/shared/lib/preferences/text-size";

/**
 * What the width and language sweeps read of a screen at rest: text cut by its own box, a page wider
 * than its window, a control past the window's edge. The app's sweeps and the website's share them.
 */

interface Clip {
  readonly text: string;
  readonly tag: string;
  readonly testId: string;
  readonly axis: "x" | "y";
  readonly scroll: number;
  readonly client: number;
}

/** Text cut by its own box, one line each; an open settings sheet is read alone, since it covers the screen. */
export async function clippedText(page: Page): Promise<string[]> {
  await page.evaluate(() => document.fonts.ready);
  const clips = await page.evaluate(() => {
    const found: Clip[] = [];
    const root = document.querySelector('[data-testid="app-settings-popover"]') ?? document.body;
    for (const element of Array.from(root.querySelectorAll<HTMLElement>("*"))) {
      const own = Array.from(element.childNodes)
        .filter((node) => node.nodeType === Node.TEXT_NODE)
        .map((node) => node.textContent ?? "")
        .join("")
        .trim();
      if (!own) continue;
      const rect = element.getBoundingClientRect();
      // Only a line with no height is out of sight (an `sr-only` label is 1px square). Text squeezed
      // to no width still stands on its line: a branch name cut to 0px beside its arrow passed here.
      if (rect.height <= 2) continue;
      if (element.closest('[data-testid="docs-editor-path"]')) continue;
      const style = getComputedStyle(element);
      if (style.visibility === "hidden" || style.display === "none") continue;
      const clipsX = style.overflowX !== "visible" && element.scrollWidth > element.clientWidth + 1;
      const clipsY = style.overflowY !== "visible" && style.overflowY !== "auto" && style.overflowY !== "scroll" && element.scrollHeight > element.clientHeight + 1;
      if (!clipsX && !clipsY) continue;
      found.push({
        text: own.slice(0, 60),
        tag: element.tagName.toLowerCase(),
        testId: element.closest("[data-testid]")?.getAttribute("data-testid") ?? "",
        axis: clipsX ? "x" : "y",
        scroll: clipsX ? element.scrollWidth : element.scrollHeight,
        client: clipsX ? element.clientWidth : element.clientHeight,
      });
    }
    return found;
  });
  return clips.map((c) => `${c.axis} ${c.scroll}/${c.client} <${c.tag}> [${c.testId}] ${c.text}`);
}

/**
 * `html` and `body` set `overflow-x: hidden`, so `documentElement.scrollWidth` never grows; only
 * `body.scrollWidth` reports content pushed past the edge. `overflow-sweep.spec.ts` holds that with a plant.
 */
export async function measureOverflow(page: Page) {
  return page.evaluate(() => ({
    scroll: document.documentElement.scrollWidth,
    bodyScroll: document.body.scrollWidth,
    client: document.documentElement.clientWidth,
  }));
}

/** Named so a spec's plant calls the same predicate as its gate; deleting a term then turns the plant red. */
export function isOverflowing({ scroll, bodyScroll, client }: { scroll: number; bodyScroll: number; client: number }): boolean {
  return scroll > client || bodyScroll > client;
}

/** Text and controls standing past the window's left or right edge, where nobody can reach them. */
export async function outsideWindow(page: Page): Promise<{ tag: string; text: string; left: number; right: number }[]> {
  return page.evaluate(() => {
    const vw = document.documentElement.clientWidth;
    /*
     * A horizontal scroller's children are not page overflow. The exemption is opt-in through
     * `data-scroll-x`: CSS computes `overflow-x: visible` to `auto` when `overflow-y` is not visible,
     * so keying on computed `overflow-x` matches the page's own vertical scroll container.
     */
    const reachableByScrolling = (el: Element): boolean => {
      const strip = el.parentElement?.closest("[data-scroll-x]") ?? null;
      if (!strip) return false;
      if (strip.scrollWidth <= strip.clientWidth + 1) return false;
      const box = strip.getBoundingClientRect();
      // The strip itself must be on screen; only its content may sit past the edge.
      return box.right <= vw + 1 && box.left >= -1;
    };
    const offenders: { tag: string; text: string; left: number; right: number }[] = [];
    for (const el of Array.from(document.querySelectorAll("button, a, h1, h2, h3, p, li, dt, dd, input, kbd, [role='tab']"))) {
      const r = el.getBoundingClientRect();
      // Excludes sr-only (1px) and non-rendered elements.
      if (r.width < 2 || r.height < 2) continue;
      if (getComputedStyle(el).visibility === "hidden") continue;
      if (reachableByScrolling(el)) continue;
      if (r.right > vw + 1 || r.left < -1) {
        offenders.push({ tag: el.tagName, text: (el.textContent ?? "").trim().slice(0, 48), left: Math.round(r.left), right: Math.round(r.right) });
      }
    }
    return offenders;
  });
}

/**
 * The narrowest window width of every band the loaded stylesheets' width media queries cut, from
 * `floor` up, sorted. Overflow appears at a band's narrow edge, and two widths in one band render the
 * same rules, so a width between two queries measures nothing a band's floor did not.
 */
export async function mediaBandFloors(page: Page, floor: number): Promise<number[]> {
  return page.evaluate((from) => {
    const starts = new Set<number>();
    const px = (value: string, unit: string) => Number(value) * (unit === "rem" ? 16 : 1);
    const visit = (rules: CSSRuleList) => {
      for (const rule of [...rules]) {
        if (rule instanceof CSSMediaRule) {
          const text = rule.conditionText;
          for (const [, value, unit] of text.matchAll(/(?:min-width:\s*|width\s*>=\s*)([\d.]+)(px|rem)/g)) starts.add(Math.ceil(px(value!, unit!)));
          for (const [, value, unit] of text.matchAll(/max-width:\s*([\d.]+)(px|rem)/g)) starts.add(Math.floor(px(value!, unit!)) + 1);
          for (const [, value, unit] of text.matchAll(/width\s*<\s*([\d.]+)(px|rem)/g)) starts.add(Math.ceil(px(value!, unit!)));
        }
        if ("cssRules" in rule) visit((rule as CSSGroupingRule).cssRules);
      }
    };
    for (const sheet of [...document.styleSheets]) {
      try {
        visit(sheet.cssRules);
      } catch {
        // A sheet from another origin keeps its rules to itself; the app serves none.
      }
    }
    return [from, ...[...starts].filter((width) => width > from)].sort((x, y) => x - y);
  }, floor);
}

/** The frame shown at the right and foot of the page's sheet. */
export const SHEET_GAP = 8;

/** Where an area stands on the sheet (`areaClass`): from its foot, and from its side. */
export const AREA_INSET = 12;
export const AREA_GAP = 8;

/** The window whose map is as large as one with no frame round it, for motion that was judged at that size. */
export const windowRoundMap = ({ width, height }: { width: number; height: number }) => ({ width: width + SHEET_GAP, height: height + SHEET_GAP });

/** The smallest window the app allows (`src-tauri/tauri.conf.json`), and the text sizes Settings offers. */
export const SMALLEST_WINDOW = { width: 1040, height: 720 } as const;
export const TEXT_SIZES = Object.keys(TEXT_SIZE_ROOT_PERCENT) as TextSize[];

/** Chooses Settings' text size before the page's first load, as a person who set it earlier has it. */
export async function setTextSize(page: Page, size: TextSize): Promise<void> {
  await page.addInitScript((value) => window.localStorage.setItem("atlas.appearance.text-size", value), size);
}

/**
 * The words of up to 24 characters that a line break splits inside `root`: a column narrower than its
 * words. Longer runs (a path, a hash) may break. Hidden text is not read.
 */
export async function wordsBrokenInside(root: Locator): Promise<string[]> {
  return root.evaluate((element) => {
    const broken: string[] = [];
    const texts = document.createTreeWalker(element, NodeFilter.SHOW_TEXT);
    for (let node = texts.nextNode(); node; node = texts.nextNode()) {
      const box = node.parentElement!;
      if (box.clientWidth === 1 || box.closest('[aria-hidden="true"]') || getComputedStyle(box).visibility === "hidden") continue;
      for (const word of (node.textContent ?? "").matchAll(/(?<=\s|^)\S{2,24}(?=\s|$)/g)) {
        const range = document.createRange();
        range.setStart(node, word.index);
        range.setEnd(node, word.index + word[0].length);
        if (new Set([...range.getClientRects()].map((rect) => Math.round(rect.top))).size > 1) broken.push(word[0]);
      }
    }
    return broken;
  });
}
