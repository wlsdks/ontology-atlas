import { expect, test, type Page } from '@playwright/test';
import en from '../../../messages/en.json' with { type: 'json' };
import { FIT_LOCALES } from '../locales';
import { atlasSampleFiles, installDesktopRailRuntime } from '../desktop-rail-arrival-harness';
import { openMapOnApp, READY_AGENT } from './open-map-on-app';
import { storefrontSampleFiles } from './storefront-sample-files';
import { waitForMapSettled } from '../settle';

async function openOnApp(page: Page, address: string) {
  const sample = address.includes('/architecture/') ? atlasSampleFiles() : storefrontSampleFiles();
  await installDesktopRailRuntime(page, sample, READY_AGENT, { replaceFixture: true });
  await openMapOnApp(page, address);
}

type CaptionBox = { edgeId: string; text: string; minX: number; maxX: number; minY: number; maxY: number };

for (const width of [1280, 1920]) {
  test(`expanded INDEX keeps search and meaning reachable at ${width}px`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await openOnApp(page, '/en/topology/?e2e=1&guides=off&index=expanded');
    await expect(page.getByTestId('topology-index-panel')).toBeVisible();
    await page.getByTestId('topology-concept-search').click({ timeout: 8000 });
    await expect(page.locator('[cmdk-item]').first()).toBeVisible();
    await page.keyboard.press('Escape');
    await page.getByTestId('topology-vault-agent-toggle').click({ timeout: 8000 });
    await expect(page.getByTestId('analysis-workbench')).toBeVisible();
  });
}

test.beforeEach(async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
});

test('the open agent dock draws bounded directional relation captions on the map', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 945 });
  await openOnApp(page, '/en/topology/?e2e=1&guides=off&p=capability%3Acart&open=domain%3Aorder%2Cproject%3Astorefront');
  await page.getByTestId('map-detail-panel-action-ask-agent').click();
  const workbench = page.getByTestId('analysis-workbench');
  await expect(workbench).toBeVisible();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __atlasMap?: { relationCaptions?: () => CaptionBox[] } }).__atlasMap?.relationCaptions?.().length ?? 0)).toBeGreaterThan(0);
  const proof = await page.evaluate(() => {
    const api = (window as unknown as { __atlasMap: { relationCaptions: () => CaptionBox[]; labels: () => Array<Omit<CaptionBox, 'edgeId'>> } }).__atlasMap;
    const captions = api.relationCaptions(); const labels = api.labels();
    const overlaps = (a: Omit<CaptionBox, 'edgeId'>, b: Omit<CaptionBox, 'edgeId'>) => a.minX < b.maxX && a.maxX > b.minX && a.minY < b.maxY && a.maxY > b.minY;
    return { captions, overlaps: captions.flatMap((caption) => labels.filter((label) => overlaps(caption, label))) };
  });
  expect(proof.captions.length).toBeLessThanOrEqual(24);
  expect(proof.captions.some((caption) => /[→↘↓↙←↖↑↗]/u.test(caption.text))).toBe(true);
  expect(proof.overlaps).toEqual([]);
  await page.getByTestId('analysis-workbench-close').click();
  await expect(workbench).toBeHidden();
  await expect.poll(() => page.evaluate(() => (window as unknown as { __atlasMap?: { relationCaptions?: () => CaptionBox[] } }).__atlasMap?.relationCaptions?.().length ?? -1)).toBe(0);
});

for (const locale of FIT_LOCALES) {
for (const width of [1040, 2560]) {
  test(`${locale}: meaning review and close remain reachable at ${width}px`, async ({ page }) => {
    const height = width <= 1040 ? 720 : 1080;
    await page.setViewportSize({ width, height });
    await openOnApp(page, `/${locale}/topology/?e2e=1&guides=off&index=collapsed`);
    await page.getByTestId('topology-vault-agent-toggle').click();
    const panel = page.getByTestId('analysis-workbench');
    await expect(panel).toBeVisible();
    await page.waitForFunction(() => {
      const surface = document.querySelector('[data-agent-dock-surface="inset"]');
      const frame = document.querySelector('[data-agent-dock-frame]');
      return surface && frame && Number(getComputedStyle(surface).opacity) > 0.99 && [...surface.getAnimations(), ...frame.getAnimations()].every((animation) => animation.playState !== 'running');
    });
    const proof = await panel.evaluate((element) => {
      const box = element.getBoundingClientRect();
      const close = element.querySelector<HTMLButtonElement>('[data-testid="analysis-workbench-close"]')!;
      const button = close.getBoundingClientRect();
      const hit = document.elementFromPoint(button.x + button.width / 2, button.y + button.height / 2);
      const canvas = document.querySelector('[data-testid="ontology-map-canvas"]')!.getBoundingClientRect();
      return { left: box.left, right: box.right, bottom: box.bottom, viewportWidth: innerWidth, viewportHeight: innerHeight, closeReachable: !!hit && close.contains(hit), canvasWidth: canvas.width, canvasRight: canvas.right, panelFont: getComputedStyle(element).fontSize };
    });
    expect(proof.left).toBeGreaterThanOrEqual(0);
    expect(proof.right).toBeLessThanOrEqual(proof.viewportWidth);
    expect(proof.bottom).toBeLessThanOrEqual(proof.viewportHeight);
    expect(proof.closeReachable).toBe(true);
    expect(proof.canvasWidth).toBeGreaterThanOrEqual(480);
    expect(proof.canvasRight).toBeLessThanOrEqual(proof.left);
    await page.getByTestId('analysis-workbench-close').click();
    await expect(panel).toBeHidden();
  });
}
}

test('Architecture exposes version history without requiring an agent process', async ({ page }) => {
  await page.setViewportSize({ width: 1040, height: 720 });
  await openOnApp(page, '/en/architecture/?view=architecture&guides=off');
  await page.getByTestId('architecture-review-open').click();
  await expect(page.getByTestId('analysis-workbench')).toBeVisible();
  await expect(page.getByRole('tab', { name: en.analysisWorkbench.history })).toHaveAttribute('aria-selected', 'true');
  await expect(page.getByTestId('architecture-inspector')).toBeHidden();
});

test.describe('keyboard review at the app minimum window', () => {
  test.use({ viewport: { width: 1040, height: 720 } });
  test('an opening review answers Escape before its focus handoff finishes', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await openOnApp(page, '/en/topology/?e2e=1&guides=off&index=collapsed');
    await waitForMapSettled(page);
    const opener = page.getByTestId('topology-vault-agent-toggle');
    for (let cycle = 0; cycle < 6; cycle += 1) {
      await opener.focus();
      await page.keyboard.press('Enter');
      await page.keyboard.press('Escape');
      await expect(opener).toHaveAttribute('aria-expanded', 'false');
      await expect(page.getByTestId('analysis-workbench')).toBeHidden();
      await expect(opener).toBeFocused();
    }
  });
  for (const route of ['topology', 'architecture']) {
    test(`${route}: review takes visible focus and restores its opener`, async ({ page }) => {
      await openOnApp(page, `/en/${route}/?${route === 'architecture' ? 'view=architecture&' : ''}e2e=1&guides=off&index=collapsed`);
      const opener = page.getByTestId(route === 'topology' ? 'topology-vault-agent-toggle' : 'architecture-review-open');
      await expect(opener).toBeVisible();
      await opener.focus();
      await expect(opener).toBeFocused();
      await page.keyboard.press('Enter');
      const panel = page.getByTestId('analysis-workbench');
      await expect(page.getByTestId('analysis-workbench-close')).toBeFocused();
      for (let i = 0; i < 5; i++) {
        await page.keyboard.press('Tab');
        expect(await page.evaluate(() => {
          const focused = document.activeElement;
          if (!(focused instanceof HTMLElement) || focused === document.body) return true;
          const rect = focused.getBoundingClientRect();
          const hit = document.elementFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2);
          return !!hit && focused.contains(hit) && !focused.closest('[inert]');
        })).toBe(true);
      }
      await page.getByTestId('analysis-workbench-close').focus();
      await page.keyboard.press('Escape');
      await expect(panel).toBeHidden();
      await expect(opener).toBeFocused();
    });
  }
});
