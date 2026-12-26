import type { Page } from '@playwright/test';

/** What opens the map's talk: Moru in the app, his face in the toolbar once he is taken off the screen, the chip on the site. */
export const MAP_CHAT_DOOR = /^(moru|moru-tile|topology-vault-agent-toggle)$/;

/** The width of the map no conversation stands on. The canvas itself runs on beneath the dock. */
export const openMapWidth = (page: Page): Promise<number> => page.evaluate(() => {
  const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
  const dock = document.querySelector('[data-dock-frame="open"]');
  return Math.round(Math.min(canvas.right, dock?.getBoundingClientRect().left ?? canvas.right) - canvas.left);
});

/** For a spec about the toolbar's door: Moru taken off the screen, as from his menu. */
export async function takeMoruOff(page: Page): Promise<void> {
  await page.addInitScript(() => localStorage.setItem("atlas.moru.shown", "off"));
}
