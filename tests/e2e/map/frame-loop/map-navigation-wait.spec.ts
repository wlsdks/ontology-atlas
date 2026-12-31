import { expect, test } from '@playwright/test';
import { installDesktopRailRuntime, mountDesktopVault, NATIVE_LATENCY_MS } from '../../desktop-rail-arrival-harness';

test('Map takes no press until its canvas is drawn', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await mountDesktopVault(page);
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page.getByRole('heading', { name: 'Work', exact: true })).toBeVisible();
  await page.evaluate(() => {
    const events: { type: string; pathname: string; inert: boolean; canvas: boolean }[] = [];
    (window as unknown as { mapWaitEvents: typeof events }).mapWaitEvents = events;
    let waiting = false;
    const observer = new MutationObserver(() => {
      const active = !!document.querySelector('[data-testid="map-navigation-wait"]:not([inert])');
      if (active === waiting) return;
      waiting = active;
      events.push({ type: active ? 'pending' : 'released', pathname: location.pathname,
        inert: document.querySelector('[data-app-shell-pane]')?.hasAttribute('inert') ?? false,
        canvas: !!document.querySelector('canvas[data-surface-role="map-canvas"]'),
      });
    });
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['inert'] });
  });
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page).toHaveURL(/\/topology\//);
  await expect(page.getByTestId('map-navigation-wait')).toHaveCount(0);
  await expect(page.locator('[data-app-shell-pane]')).not.toHaveAttribute('inert');
  const events = await page.evaluate(() => (window as unknown as { mapWaitEvents: { type: string; pathname: string; inert: boolean; canvas: boolean }[] }).mapWaitEvents);
  expect(events).toHaveLength(2);
  expect(events[0]).toMatchObject({ type: 'pending', inert: true });
  expect(events[1]).toMatchObject({ type: 'released', inert: false, canvas: true });

  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page.getByRole('heading', { name: 'Work', exact: true })).toBeVisible();
  await page.keyboard.press('g');
  await page.keyboard.press('m');
  await expect(page.getByTestId('map-navigation-wait')).toHaveCount(0);
  await expect(page.locator('canvas[data-surface-role="map-canvas"]')).toBeFocused();
});

test('the screen being left stands whole until the map is in its place, and the rail marks the map at the press', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await mountDesktopVault(page);
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page.getByRole('heading', { name: 'Work', exact: true })).toBeVisible();
  await expect(page.locator('html[data-route-crossfade]')).toHaveCount(0);
  type Frame = { cover: number | null; faded: number; keeps: string | null; named: string | null; measuredBy: string | null; scene: boolean; arrived: boolean; drawn: boolean; railMap: string | null };
  const frames = page.evaluate(() => new Promise<Frame[]>((resolve) => {
    const out: Frame[] = [];
    const whole = [...document.querySelectorAll('[data-app-shell-pane] *')].filter((part) => getComputedStyle(part).opacity === '1');
    const start = performance.now();
    const tick = () => {
      const cover = document.querySelector('[data-testid="map-navigation-wait"]');
      const frame: Frame = {
        cover: cover ? Number(getComputedStyle(cover).opacity) : null,
        faded: whole.filter((part) => part.isConnected && part.closest('[data-testid="map-navigation-kept"]') && getComputedStyle(part).opacity !== '1').length,
        keeps: document.querySelector('[data-testid="map-navigation-kept"] h1')?.textContent ?? null,
        named: document.querySelector('[data-testid="map-navigation-kept"] main')?.id || document.querySelector('[data-testid="map-navigation-kept"] [data-testid]')?.getAttribute('data-testid') || null,
        measuredBy: document.querySelector('[data-testid="map-navigation-kept"] :has(> main)')?.computedStyleMap().get('container-name')?.toString() ?? null,
        scene: cover?.getAttribute('data-map-navigation-scene') === 'shown',
        arrived: !!document.querySelector('[data-testid="topology-map-surface"], [data-testid="map-entry-fallback"]'),
        drawn: !!document.querySelector('canvas[data-surface-role="map-canvas"]'),
        railMap: document.querySelector('[data-testid="app-nav-rail-item-map"]')?.getAttribute('data-active') ?? null,
      };
      out.push(frame);
      if (performance.now() - start < 4000 && !(frame.drawn && frame.cover === null)) requestAnimationFrame(tick);
      else resolve(out);
    };
    requestAnimationFrame(tick);
  }));
  await page.getByTestId('app-nav-rail-item-map').click();
  const seen = await frames;
  const marked = seen.findIndex((frame) => frame.railMap === 'true');
  const arrival = seen.findIndex((frame) => frame.arrived);
  expect(arrival, 'the map never arrived').toBeGreaterThan(-1);
  expect(marked, 'the rail still marks the page being left').toBeLessThan(arrival);
  expect(seen.slice(0, arrival).filter((frame) => frame.cover !== null && !frame.scene), 'something lay over the screen being left').toEqual([]);
  expect(seen[arrival].cover, 'the map showed before it had drawn').toBe(1);
  expect(seen.filter((frame) => frame.cover !== null && !frame.scene && frame.keeps !== 'Work'), 'a bare ground stood between the two').toEqual([]);
  expect(seen.filter((frame) => frame.faded > 0), 'a part of the screen being left came in anew').toEqual([]);
  expect(seen.filter((frame) => frame.named !== null), 'a look-up of the page finds the screen being left').toEqual([]);
  expect(seen.filter((frame) => frame.keeps !== null && frame.measuredBy !== 'page'), 'the screen being left is laid out anew').toEqual([]);
});

test('leaving during map preparation does not strand an overlay', async ({ page }) => {
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await mountDesktopVault(page);
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page.getByRole('heading', { name: 'Work', exact: true })).toBeVisible();
  // Dispatch the second real navigation in the same task, before the two-frame
  // preparation boundary. The queued map push must not run afterwards.
  await page.evaluate(() => {
    (document.querySelector('[data-testid="app-nav-rail-item-map"]') as HTMLElement).click();
    (document.querySelector('[data-testid="app-nav-rail-item-architecture"]') as HTMLElement).click();
  });
  await expect(page).toHaveURL(/\/architecture\//);
  await expect(page.getByTestId('map-navigation-wait')).toHaveCount(0);
  await expect(page.locator('[data-app-shell-pane]')).not.toHaveAttribute('inert');
});

test('reduced motion keeps the waiting scene readable and still', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await mountDesktopVault(page);
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page.getByRole('heading', { name: 'Work', exact: true })).toBeVisible();
  // Defer the queued destination work, not the CSS or the feedback commit.
  // This makes the pending state inspectable without adding a product delay.
  await page.evaluate(() => {
    (window as unknown as { restoreFrame: typeof requestAnimationFrame }).restoreFrame = window.requestAnimationFrame;
    window.requestAnimationFrame = () => 0;
  });
  await page.getByTestId('app-nav-rail-item-map').click();
  const pending = page.getByTestId('map-navigation-wait');
  await expect(pending).toBeVisible();
  await expect(pending.getByRole('status')).toContainText('map');
  expect(await pending.getByRole('status').evaluate(el => el.closest('[aria-busy="true"]') === null)).toBe(true);
  await expect(pending.getByTestId('map-wait-cluster')).toHaveAttribute('data-map-wait-motion', 'still');
  const motion = await pending.locator('.map-wait-cluster, .map-wait-halo, .map-wait-point, .map-wait-orbit').evaluateAll(elements => elements.map(el => ({
    animation: getComputedStyle(el).animationName,
    transform: getComputedStyle(el).transform,
  })));
  expect(motion.length).toBeGreaterThan(0);
  expect(motion.every(item => item.animation === 'none' && item.transform === 'none')).toBe(true);
  await page.evaluate(() => {
    window.requestAnimationFrame = (window as unknown as { restoreFrame: typeof requestAnimationFrame }).restoreFrame;
  });
  await pending.getByRole('button', { name: 'Return to previous screen' }).click();
  await expect(pending).toHaveCount(0);
  await expect(page).toHaveURL(/\/work-status\//);
});

test('normal motion moves every painted orbit and the travel detector rejects a paused control', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'no-preference' });
  await installDesktopRailRuntime(page, {}, undefined, { latency: NATIVE_LATENCY_MS });
  await mountDesktopVault(page);
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page.getByRole('heading', { name: 'Work', exact: true })).toBeVisible();

  await page.evaluate(() => {
    const diagnosticWindow = window as typeof window & {
      mapWaitRestoreFrame?: typeof requestAnimationFrame;
    };
    diagnosticWindow.mapWaitRestoreFrame = window.requestAnimationFrame;
    // Hold only the queued destination progression. CSS animations keep their own clock.
    window.requestAnimationFrame = () => 0;
  });

  const pending = page.getByTestId('map-navigation-wait');
  try {
    await page.getByTestId('app-nav-rail-item-map').click();
    await expect(pending).toBeVisible();
    await expect(pending.getByRole('status')).toContainText('map');
    await expect(pending.getByRole('button', { name: 'Return to previous screen' })).toBeVisible();
    await expect(pending.getByTestId('map-wait-cluster')).toHaveAttribute('data-map-wait-motion', 'running');

    await page.evaluate(() => {
      const diagnosticWindow = window as typeof window & {
        mapWaitRestoreFrame?: typeof requestAnimationFrame;
      };
      if (!diagnosticWindow.mapWaitRestoreFrame) throw new Error('native requestAnimationFrame was not retained');
      window.requestAnimationFrame = diagnosticWindow.mapWaitRestoreFrame;
    });

    const inventory = pending.locator('.map-wait-orbit');
    await expect(inventory).toHaveCount(3);

    const measureTravel = async (measurementMs: number) => {
      const samples: Array<{
        timelineTime: number;
        orbits: Array<{
        x: number;
        y: number;
        matrix: string;
        animationName: string;
        animationDuration: string;
        animationPlayState: string;
        webAnimationCurrentTime: number | null;
        webAnimationPlayState: string | null;
        paintedRadius: number;
        }>;
      }> = [];
      let started: number | null = null;
      await expect.poll(async () => {
        const sample = await pending.evaluate(root => {
          const orbits = Array.from(root.querySelectorAll<SVGGElement>('.map-wait-orbit'));
          if (orbits.length === 0) throw new Error('orbit inventory is empty');
          return {
            timelineTime: Number(document.timeline.currentTime ?? performance.now()),
            orbits: orbits.map(orbit => {
            const circle = orbit.querySelector<SVGCircleElement>('circle[r="5"]');
            if (!circle) throw new Error('painted orbit circle is missing');
            const matrix = circle.getScreenCTM();
            if (!matrix) throw new Error('painted orbit has no screen CTM');
            const point = new DOMPoint(circle.cx.baseVal.value, circle.cy.baseVal.value).matrixTransform(matrix);
            const computed = getComputedStyle(orbit);
            const animation = orbit.getAnimations()[0];
            const bounds = circle.getBoundingClientRect();
            return {
              x: point.x,
              y: point.y,
              matrix: computed.transform,
              animationName: computed.animationName,
              animationDuration: computed.animationDuration,
              animationPlayState: computed.animationPlayState,
              webAnimationCurrentTime: typeof animation?.currentTime === 'number' ? animation.currentTime : null,
              webAnimationPlayState: animation?.playState ?? null,
              paintedRadius: Math.max(bounds.width, bounds.height) / 2,
            };
            }),
          };
        });
        samples.push(sample);
        started ??= sample.timelineTime;
        return sample.timelineTime - started;
      }).toBeGreaterThanOrEqual(measurementMs);
      return samples[0].orbits.map((first, index) => {
        const displacement = Math.max(...samples.map(sample =>
          Math.hypot(sample.orbits[index].x - first.x, sample.orbits[index].y - first.y)));
        // A visible mark travelling by at least half its own painted radius is distinguishable
        // from subpixel matrix noise without claiming a frame-rate or product-speed budget.
        const threshold = Math.max(0.5, first.paintedRadius * 0.5);
        return { first, last: samples.at(-1)?.orbits[index], displacement, threshold, samples: samples.length };
      });
    };

    const running = await measureTravel(900);
    expect(running).toHaveLength(3);
    expect(running.every(item => item.first.animationName.includes('orbit'))).toBe(true);
    expect(running.every(item => item.first.animationPlayState === 'running')).toBe(true);
    expect(running.every(item => item.displacement > item.threshold)).toBe(true);

    await inventory.evaluateAll(orbits => {
      for (const orbit of orbits as HTMLElement[]) orbit.style.animationPlayState = 'paused';
    });
    const paused = await measureTravel(120);
    expect(paused).toHaveLength(3);
    expect(paused.every(item => item.displacement > item.threshold)).toBe(false);

    await inventory.evaluateAll(orbits => {
      for (const orbit of orbits as HTMLElement[]) orbit.style.removeProperty('animation-play-state');
    });
    const restored = await measureTravel(900);
    expect(restored).toHaveLength(3);
    expect(restored.every(item => item.first.animationPlayState === 'running')).toBe(true);
    expect(restored.every(item => item.displacement > item.threshold)).toBe(true);
    console.info('MAP_WAIT_NORMAL_MOTION', JSON.stringify({ running, paused, restored }));
  } finally {
    await page.evaluate(() => {
      const diagnosticWindow = window as typeof window & {
        mapWaitRestoreFrame?: typeof requestAnimationFrame;
      };
      if (diagnosticWindow.mapWaitRestoreFrame) {
        window.requestAnimationFrame = diagnosticWindow.mapWaitRestoreFrame;
        delete diagnosticWindow.mapWaitRestoreFrame;
      }
      document.querySelectorAll<HTMLElement>('.map-wait-orbit').forEach(orbit => {
        orbit.style.removeProperty('animation-play-state');
      });
    });
    if (await pending.count()) {
      await pending.getByRole('button', { name: 'Return to previous screen' }).click();
      await expect(pending).toHaveCount(0);
    }
  }
});

test('Map entry reveals the start actions for an empty folder', async ({ page }) => {
  await page.setViewportSize({ width: 1512, height: 982 });
  await installDesktopRailRuntime(page, {}, undefined, { replaceFixture: true });
  await page.goto('/en/?guides=off');
  await page.getByTestId('first-run-open').click();
  const start = page.getByTestId('map-start');
  await expect(start).toBeVisible();
  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page).toHaveURL(/\/work-status\//);
  await page.getByTestId('app-nav-rail-item-map').click();
  await expect(page).toHaveURL(/\/topology\//);
  await expect(page.getByTestId('map-navigation-wait')).toHaveCount(0);
  await expect(page.locator('[data-app-shell-pane]')).not.toHaveAttribute('inert');
  await expect(start).toBeVisible();
  await expect(start.getByRole('button').last()).toBeEnabled();
  await expect(page.locator('canvas[data-surface-role="map-canvas"]')).toHaveCount(0);

  await page.getByTestId('app-nav-rail-item-workStatus').click();
  await expect(page).toHaveURL(/\/work-status\//);
  // The address changes before the screen: keys pressed over the map still on show never leave it.
  await expect(start).toHaveCount(0);
  await page.keyboard.press('g');
  await page.keyboard.press('m');
  await expect(page).toHaveURL(/\/topology\//);
  await expect(page.getByTestId('map-navigation-wait')).toHaveCount(0);
  await expect(start).toBeVisible();
  await expect.poll(() => page.evaluate(() => document.querySelector('#main')?.contains(document.activeElement))).toBe(true);
});
