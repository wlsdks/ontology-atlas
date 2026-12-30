import type { Page } from "@playwright/test";

import { beQuiet } from "./open-story";
import type { StoryWords } from "./story-words";
import type { Box } from "./story-boxes";

/** One real part of the running app, laid out by itself at a phone's width on the ground it stands on in the app. */

export interface LonePart {
  png: Buffer;
  /** CSS pixels of the part, without the air around it. */
  width: number;
  height: number;
  ground: string;
  /** Where an element inside it stands, from the part's own corner. */
  boxOf: (selector: string, text?: string) => Promise<Box>;
}

const AT = 40;

/** Pins the part to a fixed place and hides everything else. */
const standAlone = (page: Page, selector: string, width: number) => page.evaluate(({ selector, width, at }) => {
  const part = [...document.querySelectorAll<HTMLElement>(selector)].find((each) => each.checkVisibility());
  if (!part) return null;
  const ancestors: HTMLElement[] = [];
  for (let each = part.parentElement; each; each = each.parentElement) ancestors.unshift(each);
  if (!part.dataset.ground) {
    // All the grounds under the part, laid over each other: a see-through card keeps its shade.
    const context = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    for (const each of ancestors) {
      context.fillStyle = getComputedStyle(each).backgroundColor;
      context.fillRect(0, 0, 1, 1);
    }
    part.dataset.ground = `rgb(${[...context.getImageData(0, 0, 1, 1).data].slice(0, 3)})`;
  }
  const set = (element: HTMLElement, styles: Record<string, string>) => { for (const [name, value] of Object.entries(styles)) element.style.setProperty(name, value, "important"); };
  part.dataset.lone = "";
  set(part, { position: "fixed", left: `${at}px`, top: `${at}px`, right: "auto", bottom: "auto", width: `${width}px`, "max-width": "none", "min-width": "0", margin: "0", transform: "none", translate: "none", "z-index": "2147483000", animation: "none", transition: "none" });
  // An ancestor that clips, moves or contains would keep the part in its own place.
  for (const each of ancestors.filter((element) => element !== document.documentElement)) {
    set(each, { transform: "none", translate: "none", scale: "none", filter: "none", "backdrop-filter": "none", contain: "none", "container-type": "normal", perspective: "none", "will-change": "auto", overflow: "visible", "clip-path": "none", mask: "none", opacity: "1", animation: "none" });
  }
  if (!document.querySelector("style[data-lone-veil]")) {
    const veil = document.createElement("style");
    veil.dataset.loneVeil = "";
    veil.textContent = `html, body { background: ${part.dataset.ground} !important } body * { visibility: hidden !important } [data-lone], [data-lone] * { visibility: visible !important }`;
    document.head.append(veil);
  }
  const { x, y, width: wide, height } = part.getBoundingClientRect();
  return { x, y, width: wide, height, ground: part.dataset.ground };
}, { selector, width, at: AT });

/** Cuts the part, with `air` of its ground around it; `styles` lets it fold to a width the app's own window never has. */
export async function cutLonePart(page: Page, words: StoryWords, selector: string, width: number, { air = { x: 0, y: 0 }, styles = "" }: { air?: { x: number; y: number }; styles?: string } = {}): Promise<LonePart> {
  await beQuiet(page, words);
  if (styles) await page.addStyleTag({ content: styles });
  await standAlone(page, selector, width);
  await page.waitForTimeout(300);
  const part = await standAlone(page, selector, width);
  if (!part) throw new Error(`the window has no ${selector}`);
  if (Math.abs(part.width - width) > 1) throw new Error(`${selector} is ${part.width} px wide, not ${width}`);
  const png = await page.screenshot({ clip: { x: part.x - air.x, y: part.y - air.y, width: part.width + 2 * air.x, height: part.height + air.y } });
  return {
    png, width: part.width, height: part.height, ground: part.ground,
    boxOf: async (inside, text) => {
      const box = await page.locator(`[data-lone] ${inside}`).filter({ visible: true, ...(text ? { hasText: text } : {}) }).first().boundingBox();
      if (!box) throw new Error(`${selector} has no ${inside}${text ? ` that says "${text}"` : ""}`);
      return [box.x - part.x, box.y - part.y, box.width, box.height];
    },
  };
}
