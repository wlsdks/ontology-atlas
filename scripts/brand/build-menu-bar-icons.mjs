/**
 * Draws the menu bar's compass states from `assets/brand/menu-bar/*.svg`, black and clear, two pixels
 * a point: macOS tints a template picture itself and shows it 22 points high.
 */
import { mkdirSync, readdirSync, writeFileSync } from 'node:fs';
import { basename, join } from 'node:path';

import sharp from 'sharp';

export const MENU_BAR_SOURCES = 'assets/brand/menu-bar';
export const MENU_BAR_ICONS = 'src-tauri/icons/menu-bar';
const PIXELS = 44;

/**
 * Each state's name and its picture's bytes.
 * @returns {Promise<[string, Buffer][]>}
 */
export async function menuBarIcons(root = process.cwd()) {
  const sources = readdirSync(join(root, MENU_BAR_SOURCES)).filter((file) => file.endsWith('.svg')).sort();
  return Promise.all(
    sources.map(async (file) => [
      basename(file, '.svg'),
      await sharp(join(root, MENU_BAR_SOURCES, file), { density: (72 * PIXELS) / 22 }).resize(PIXELS, PIXELS).ensureAlpha().png().toBuffer(),
    ]),
  );
}

if (import.meta.main) {
  mkdirSync(MENU_BAR_ICONS, { recursive: true });
  for (const [state, png] of await menuBarIcons()) writeFileSync(join(MENU_BAR_ICONS, `${state}.png`), png);
}
