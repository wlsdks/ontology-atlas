import type { Page } from "@playwright/test";

import type { Piece } from "./compose-picture";
import type { WindowOf } from "./open-story";

/** What every picture for a phone is cut and laid with. */

export const PHONE_SCALE = 3;
export const RADIUS = 12;
export const TALL: WindowOf = { size: { width: 1488, height: 1300 }, scale: PHONE_SCALE, textSize: "large" };
/** History, where a branch is merged. */
export const HISTORY: WindowOf = { ...TALL, size: { width: 1488, height: 900 } };
export const TALL_PLAIN: WindowOf = { ...TALL, textSize: "default" };

export const pieceOf = (part: { png: Buffer; height: number; width: number }, x: number, y: number, more: Partial<Piece> = {}): Piece => ({ png: part.png, scale: PHONE_SCALE, at: [x, y, part.width, part.height], radius: RADIUS, ...more });

/** Opens a page, takes what it needs from it, and closes it. */
export async function from<Taken>(opening: Promise<Page>, take: (page: Page) => Promise<Taken>): Promise<Taken> {
  const page = await opening;
  const taken = await take(page);
  await page.context().close();
  return taken;
}

export const TREE = '[data-cut="tree"]';
/** Its rows ask the list around it how wide it is, and a part cut out leaves that list behind: with no answer a row draws its wide and its narrow words. */
export const TREE_ASKS = "[data-lone] { container: list / inline-size }";
/** Names the smallest part of the window that holds every branch of the tree. */
export const markTree = (page: Page) => page.evaluate(() => {
  const rows = [...document.querySelectorAll('[data-testid="git-tree-row"]')];
  let tree = rows[0]?.parentElement ?? null;
  while (tree && !rows.every((row) => tree!.contains(row))) tree = tree.parentElement;
  if (tree) tree.dataset.cut = "tree";
});
