import { expect, test } from '@playwright/test';

import { nextPressFocusesLikeWebKit, openSwitcher, recordSwitcherToggles, switcherToggles } from './app-chrome-harness';
import { holdDesktopReads, installDesktopRailRuntime, mountDesktopVault, NATIVE_LATENCY_MS, releaseDesktopReads, storefrontFiles } from '../desktop-rail-arrival-harness';
import { waitForMapSettled, waitForMapStill, waitFrames } from '../settle';
import { LOCALE_OWN_NAME } from '../../../src/i18n/locales';

test.describe('the vault switcher', () => {
  test.use({ viewport: { width: 1512, height: 949 } });

  test('switching folders keeps the rail, the folder chip and its focus still and says what it is opening', async ({ page }) => {
    test.setTimeout(180_000);
    await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
    await mountDesktopVault(page);
    await expect(page.getByTestId('vault-switch-chip')).toBeVisible({ timeout: 60_000 });
    const mapItem = page.getByTestId('app-nav-rail-item-map');
    const before = await mapItem.evaluate((el) => el.getBoundingClientRect().top);

    await openSwitcher(page);
    // Sample every frame from the press until the new folder has landed.
    await page.evaluate(() => {
      const samples: Array<{ at: number; tile: boolean; mapTop: number | null; pending: boolean; pendingText: string; active: string; busy: boolean }> = [];
      (window as unknown as { __chromeSamples: typeof samples }).__chromeSamples = samples;
      const start = performance.now();
      const tick = () => {
        const map = document.querySelector('[data-testid="app-nav-rail-item-map"]');
        const pending = document.querySelector('[data-testid="vault-route-identity-pending"]');
        const chip = document.querySelector('[data-testid="vault-switch-chip"]');
        const active = document.activeElement as HTMLElement | null;
        samples.push({
          at: Math.round(performance.now() - start),
          tile: document.querySelector('[data-testid="vault-switch-chip"]') !== null,
          mapTop: map ? map.getBoundingClientRect().top : null,
          pending: pending !== null,
          pendingText: (pending?.textContent ?? '').trim(),
          active: active?.getAttribute('data-testid') ?? active?.tagName ?? 'none',
          busy: chip?.getAttribute('data-busy') === 'true',
        });
        // measurement window: the claim is about every frame of the switch, sampled in the page.
        if (performance.now() - start < 6000) requestAnimationFrame(tick);
        else (window as unknown as { __chromeSamplesDone: boolean }).__chromeSamplesDone = true;
      };
      requestAnimationFrame(tick);
    });
    // Let run, the opening can end before the press returns.
    await holdDesktopReads(page, Object.keys(storefrontFiles()));
    await page.getByTestId('vault-switch-pick-other').click();
    await expect(page.getByTestId('vault-switch-chip')).toHaveAttribute('data-busy', 'true');
    await releaseDesktopReads(page);
    await expect(page.getByTestId('vault-switch-chip')).not.toHaveAttribute('data-busy');
    await page.waitForFunction(() => (window as unknown as { __chromeSamplesDone?: boolean }).__chromeSamplesDone === true, undefined, {
      timeout: 30_000,
    });
    const samples = await page.evaluate(
      () => (window as unknown as { __chromeSamples: Array<{ at: number; tile: boolean; mapTop: number | null; pending: boolean; pendingText: string; active: string; busy: boolean }> }).__chromeSamples,
    );
    expect(samples.length, 'no frames were sampled').toBeGreaterThan(10);
    const tileGone = samples.filter((s) => !s.tile).map((s) => s.at);
    expect(tileGone, 'the folder chip left the screen while the folder switched').toEqual([]);
    const moved = samples.filter((s) => s.mapTop !== null && Math.abs(s.mapTop - before) > 0.5);
    expect(moved.map((s) => `${s.at}ms y=${s.mapTop}`), 'rail items jumped').toEqual([]);
    const silent = samples.filter((s) => s.pending && s.at > 450 && s.pendingText.length === 0);
    expect(silent.map((s) => s.at), 'the neutral pane stood with nothing on it').toEqual([]);
    const busyFrames = samples.filter((s) => s.busy);
    // No count of frames: how many fit in the load is the machine's pace, not the app's.
    expect(busyFrames.length, 'the switch never showed a busy chip').toBeGreaterThan(0);
    const lost = busyFrames.filter((s) => s.active !== 'vault-switch-chip');
    expect(lost.map((s) => `${s.at}ms ${s.active}`), 'focus left the chip during the load').toEqual([]);
    // After the switch, the keyboard is back on the chip it started from.
    await expect(page.getByTestId('vault-switch-chip')).toBeFocused({ timeout: 10_000 });
  });

  for (const viewport of [{ width: 1040, height: 720 }]) {
    test(`Escape plays the exit and returns focus to the chip at ${viewport.width}`, async ({ page }) => {
      test.setTimeout(120_000);
      await page.setViewportSize(viewport);
      await installDesktopRailRuntime(page);
      await mountDesktopVault(page);
      await openSwitcher(page);
      // Looked at from inside the page: a slow machine can end the exit before an answer from outside it.
      await page.evaluate(() => {
        const seen = window as unknown as { __frameAfterEscape: Promise<boolean> };
        seen.__frameAfterEscape = new Promise((resolve) => {
          document.addEventListener('keydown', () => requestAnimationFrame(() =>
            resolve(document.querySelector('[data-testid="vault-switch-popover"]') !== null)), { once: true, capture: true });
        });
      });
      await page.keyboard.press('Escape');
      const present = await page.evaluate(() => (window as unknown as { __frameAfterEscape: Promise<boolean> }).__frameAfterEscape);
      expect(present, 'the popover hard-cut out on Escape').toBe(true);
      await expect(page.getByTestId('vault-switch-popover')).toHaveCount(0);
      await expect(page.getByTestId('vault-switch-chip')).toBeFocused();
    });
  }

  /* Paced at 300ms, a person's typing speed; a burst of Tabs passes before the focus handling runs. */
  for (const opener of ['mouse'] as const) {
    test(`Tab past the popover's last control closes it and moves on from the chip (${opener})`, async ({ page }) => {
      test.setTimeout(120_000);
      await installDesktopRailRuntime(page);
      await mountDesktopVault(page);
      const tile = page.getByTestId('vault-switch-chip');
      await expect(tile).toBeVisible({ timeout: 60_000 });
      if (opener === 'mouse') {
        await openSwitcher(page);
      } else {
        await tile.focus();
        await page.keyboard.press('Enter');
        await expect(page.getByTestId('vault-switch-popover')).toBeVisible();
      }
      // What Tab from the chip reaches when no popover is in the way.
      const expected = await page.evaluate(() => {
        const sel =
          'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';
        const popover = document.querySelector('[data-testid="vault-switch-popover"]')!;
        const all = Array.from(document.body.querySelectorAll<HTMLElement>(sel)).filter(
          (n) => !popover.contains(n) && n.getClientRects().length > 0 && n.getAttribute('aria-hidden') !== 'true',
        );
        const tileEl = document.querySelector('[data-testid="vault-switch-chip"]')!;
        const next = all[all.indexOf(tileEl as HTMLElement) + 1];
        return next?.getAttribute('data-testid') ?? next?.outerHTML.slice(0, 80) ?? null;
      });
      expect(expected, 'nothing follows the chip in the tab order').not.toBeNull();
      const trail: string[] = [];
      for (let i = 0; i < 6; i += 1) {
        await page.keyboard.press('Tab');
        // Settled once focus is inside the popover, or the popover has finished leaving; the
        // assertions below report whichever state it stopped in.
        await page
          .waitForFunction(
            () => {
              const popover = document.querySelector('[data-testid="vault-switch-popover"]');
              return popover === null || popover.contains(document.activeElement);
            },
            undefined,
            { timeout: 5_000 },
          )
          .catch(() => {});
        const state = await page.evaluate(() => {
          const a = document.activeElement as HTMLElement | null;
          const popover = document.querySelector('[data-testid="vault-switch-popover"]');
          return {
            active: a?.getAttribute('data-testid') ?? a?.tagName ?? 'none',
            inPopover: popover !== null && a !== null && popover.contains(a),
            open: popover !== null,
          };
        });
        trail.push(`${state.active}${state.open ? ' [open]' : ''}`);
        expect(state.active, `focus fell to BODY: ${trail.join(' -> ')}`).not.toBe('BODY');
        if (!state.inPopover) {
          expect(state.open, `focus left but the popover stayed: ${trail.join(' -> ')}`).toBe(false);
          const active = await page.evaluate(
            () => (document.activeElement?.getAttribute('data-testid') ?? document.activeElement?.outerHTML.slice(0, 80)) ?? null,
          );
          expect(active, `Tab out did not continue from the chip: ${trail.join(' -> ')}`).toBe(expected);
          return;
        }
      }
      throw new Error(`six paced Tabs never left the popover: ${trail.join(' -> ')}`);
    });
  }

  /* The chip is its popover's toggle; the map's command bar stands for a page's title bar too. */
  for (const place of ['segment'] as const) {
    test(`a second press on the ${place} chip closes the popover once and it stays closed`, async ({ page }) => {
      test.setTimeout(120_000);
      await installDesktopRailRuntime(page);
      await mountDesktopVault(page);
      const chip = page.locator(`[data-testid="vault-switch-chip"][data-place="${place}"]`);
      await expect(chip).toBeVisible({ timeout: 60_000 });
      const popover = await openSwitcher(page, chip);
      await recordSwitcherToggles(chip);
      await nextPressFocusesLikeWebKit(page);
      await chip.click();
      expect(await switcherToggles(page), 'the press closed the popover and opened it again').toEqual(['false']);
      await expect(popover).toHaveCount(0);
      await expect(chip).toHaveAttribute('aria-expanded', 'false');
      await expect(chip).toBeFocused();
    });
  }

  test('Enter or Space on the chip while its popover is open closes it once and it stays closed', async ({ page }) => {
    test.setTimeout(120_000);
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page);
    const chip = page.getByTestId('vault-switch-chip');
    await expect(chip).toBeVisible({ timeout: 60_000 });
    for (const key of ['Enter', 'Space'] as const) {
      await test.step(key, async () => {
        await chip.focus();
        await page.keyboard.press(key);
        const popover = page.getByTestId('vault-switch-popover');
        await expect(popover).toBeFocused();
        await chip.focus();
        await expect(popover, 'focus on the chip is not focus leaving the popover').toBeVisible();
        await recordSwitcherToggles(chip);
        await page.keyboard.press(key);
        expect(await switcherToggles(page), `${key} closed the popover and opened it again`).toEqual(['false']);
        await expect(popover).toHaveCount(0);
        await expect(chip).toBeFocused();
      });
    }
  });

  test('Shift+Tab from the popover closes it and lands on the chip', async ({ page }) => {
    test.setTimeout(120_000);
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page);
    await openSwitcher(page);
    await page.keyboard.press('Shift+Tab');
    await expect(page.getByTestId('vault-switch-popover')).toHaveCount(0);
    await expect(page.getByTestId('vault-switch-chip')).toBeFocused();
  });

  test('a press on the dimmed map closes the popover and does not reach the map', async ({ page }) => {
    test.setTimeout(120_000);
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page);
    await page.goto('/en/topology/?guides=off&e2e=1', { waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('topology-index-panel')).toBeVisible({ timeout: 60_000 });
    type Node = { id: string; x: number; y: number; hidden?: boolean };
    await expect
      .poll(() => page.evaluate(() => ((window as unknown as { __atlasMap?: { nodes: () => unknown[] } }).__atlasMap?.nodes().length ?? 0)))
      .toBeGreaterThan(0);
    await waitForMapSettled(page);
    const popover = await openSwitcher(page);
    // A node the popover, which drops from the map's folder chip, leaves uncovered.
    const target = await page.evaluate(() => {
      const canvas = document.querySelector('canvas')!.getBoundingClientRect();
      const switcher = document.querySelector('[data-testid="vault-switch-popover"]')!.getBoundingClientRect();
      const nodes = (window as unknown as { __atlasMap: { nodes: () => Node[] } }).__atlasMap.nodes();
      const underSwitcher = (x: number, y: number) =>
        x > switcher.left - 24 && x < switcher.right + 24 && y > switcher.top - 24 && y < switcher.bottom + 24;
      const onScreen = nodes
        .filter((n) => !n.hidden)
        .map((n) => ({ id: n.id, x: canvas.left + n.x, y: canvas.top + n.y }))
        .filter((n) => n.x > 520 && n.x < innerWidth - 80 && n.y > 140 && n.y < innerHeight - 80 && !underSwitcher(n.x, n.y));
      return onScreen[0] ?? null;
    });
    expect(target, 'no node on screen to press').not.toBeNull();
    await expect(page.getByTestId('topology-node-popover-positioner')).toHaveCount(0);
    await page.mouse.click(target!.x, target!.y);
    await expect(popover).toHaveCount(0);
    // A press that also selected the node would reframe the map onto it; let it finish answering.
    await waitForMapStill(page);
    // The press closed the popover; it did not also focus the node under it.
    await expect(page.getByTestId('topology-node-popover-positioner')).toHaveCount(0);
  });

});

test.describe('the keyboard shortcut sheet', () => {
  test.use({ viewport: { width: 1040, height: 720 } });

  test('the shortcut list gets the sheet and the map is not offered twice', async ({ page }) => {
    test.setTimeout(120_000);
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page);
    await page.goto('/en/topology/?guides=off', { waitUntil: 'domcontentloaded' });
    await page.getByTestId('topology-shortcuts-help-button').click();
    const scroll = page.getByTestId('shortcut-sheet-scroll');
    await expect(scroll).toBeVisible();
    await expect(page.getByTestId('shortcut-sheet-scope-topology')).toHaveCount(0);
    const shares = await page.evaluate(() => {
      const dialog = document.querySelector('[role="dialog"][aria-modal="true"]')!.getBoundingClientRect();
      const region = document.querySelector('[data-testid="shortcut-sheet-scroll"]')!.getBoundingClientRect();
      return region.height / dialog.height;
    });
    expect(shares, 'the shortcut list is squeezed under a fixed footer').toBeGreaterThan(0.6);
  });
});

test.describe('settings', () => {
  test.use({ viewport: { width: 1512, height: 949 } });

  test('checking for updates keeps focus and starts its result on the pane line', async ({ page }) => {
    test.setTimeout(120_000);
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page);
    await page.locator('[data-testid="app-settings-trigger"]:visible').click();
    await page.getByTestId('app-settings-nav-about').click();
    const check = page.getByTestId('app-settings-update-check');
    await check.focus();
    await page.keyboard.press('Enter');
    await expect(check).toBeFocused();
    const result = page.getByTestId('app-settings-update-result');
    await expect(result).not.toHaveText('', { timeout: 20_000 });
    const lines = await page.evaluate(() => {
      const card = document.querySelector('[data-testid="app-settings-update-version"]')!.parentElement!;
      const out = document.querySelector('[data-testid="app-settings-update-result"]')!;
      const outRange = document.createRange();
      outRange.selectNodeContents(out);
      return {
        card: card.getBoundingClientRect().left,
        result: outRange.getBoundingClientRect().left,
        phase: out.getAttribute('data-phase'),
        color: getComputedStyle(out).color,
        tertiary: getComputedStyle(document.documentElement).getPropertyValue('--color-text-tertiary'),
      };
    });
    expect(Math.abs(lines.card - lines.result), 'result line is off the card edge').toBeLessThanOrEqual(1);
  });

  test('switching language in the sheet opens the same screen in that language', async ({ page }) => {
    test.setTimeout(120_000);
    await installDesktopRailRuntime(page);
    await page.setViewportSize({ width: 1280, height: 800 });
    await mountDesktopVault(page, 'ko');
    await page.goto('/ko/topology/?guides=off', { waitUntil: 'domcontentloaded' });
    const sheet = page.getByTestId('app-settings-popover');
    // A press before hydration lands on an inert <summary>; retry the press, not the claim.
    await expect(async () => {
      await page.locator('[data-testid="app-settings-trigger"]:visible').click();
      await expect(sheet).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await expect.poll(() => sheet.evaluate((el) => Number(getComputedStyle(el).opacity))).toBe(1);
    await sheet.getByRole('radio', { name: LOCALE_OWN_NAME.en, exact: true }).click();
    await expect(page).toHaveURL(/\/en\/topology\//, { timeout: 20_000 });
    await expect(page.locator('html')).toHaveAttribute('lang', 'en');
    // The remembered folder restores after the reload, so the rail trigger is not on screen yet;
    // the sheet comes back on the pane it was on once the trigger is.
    await expect(page.getByTestId('app-settings-popover')).toBeVisible({ timeout: 20_000 });
    await expect(page.getByTestId('app-settings-pane-screen')).toBeVisible();
  });

  test('Escape pressed while the language is still switching leaves the sheet closed', async ({ page }) => {
    test.setTimeout(120_000);
    await installDesktopRailRuntime(page);
    await mountDesktopVault(page, 'en');
    const sheet = page.getByTestId('app-settings-popover');
    const korean = page.getByRole('radio', { name: LOCALE_OWN_NAME.ko, exact: true });
    await expect(async () => {
      if (!(await sheet.isVisible())) await page.locator('[data-testid="app-settings-trigger"]:visible').click();
      await expect(korean).toBeVisible({ timeout: 2_000 });
    }).toPass({ timeout: 20_000 });
    await korean.evaluate((option: HTMLElement) => {
      option.click();
      option.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }));
    });
    await page.waitForURL('**/ko/**');
    await expect(page.locator('html')).toHaveAttribute('lang', 'ko');
    // The switch leaves a note to reopen the sheet; once it is gone, nothing can reopen it later.
    await expect.poll(() => page.evaluate(() => sessionStorage.getItem('ontology-atlas:settings-locale-focus'))).toBeNull();
    await waitFrames(page, 2);
    await expect(sheet).toBeHidden();
    await expect(page.locator('[data-testid="app-settings-trigger"]:visible')).toHaveAttribute('aria-expanded', 'false');
  });
});
