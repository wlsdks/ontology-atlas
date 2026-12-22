import { expect, test } from '@playwright/test';

import { controlClass } from '../../../src/shared/ui/control-class';
import { buttonVariants } from '../../../src/shared/ui/controls/button';
import { installDesktopRailRuntime } from '../desktop-rail-arrival-harness';

/**
 * A disabled control looks the same with and without the pointer over it. The rule is the stylesheet's
 * `hover:` (`app/globals.css`), so it is read as the browser draws it, on the shared classes: a fill,
 * a border, neither, and a fill its caller gave. The enabled one must change, or a dead `hover:` would pass.
 */
const CONTROLS = {
  filled: buttonVariants({ variant: 'primary' }),
  outlined: buttonVariants({ variant: 'outline' }),
  bare: buttonVariants({ variant: 'ghost' }),
  danger: buttonVariants({ variant: 'danger' }),
  accent: controlClass({ shape: 'chip', size: 'lg', tone: 'onAccent' }),
  // The first card's filled press (`VaultStartSteps.tsx`): its fill and border come from `className`.
  given: controlClass({
    shape: 'chip',
    size: 'lg',
    tone: 'accent',
    className: 'border-[color:var(--color-indigo-a46)] bg-[color:var(--color-indigo-a16)] hover:bg-[color:var(--color-indigo-a24)]',
  }),
};

test('a disabled control does not answer the pointer, and an enabled one does', async ({ page }) => {
  await installDesktopRailRuntime(page);
  await page.goto('/en/?guides=off');
  await page.evaluate((controls) => {
    const board = document.createElement('div');
    board.style.cssText = 'position:fixed;inset:40px auto auto 40px;z-index:99999;display:grid;grid-template-columns:repeat(6,120px);gap:16px;padding:24px;background:var(--map-panel-surface)';
    for (const state of ['disabled', 'enabled'])
      for (const [name, classes] of Object.entries(controls)) {
        const button = document.createElement('button');
        button.className = classes;
        button.style.transition = 'none';
        button.dataset.testid = `${state}-${name}`;
        button.textContent = name;
        button.disabled = state === 'disabled';
        board.append(button);
      }
    document.body.append(board);
  }, CONTROLS);

  const look = (id: string) =>
    page.getByTestId(id).evaluate((element) => {
      const { backgroundColor, borderColor, color, opacity, boxShadow } = getComputedStyle(element);
      return { backgroundColor, borderColor, color, opacity, boxShadow };
    });
  for (const name of Object.keys(CONTROLS)) {
    await page.mouse.move(0, 0);
    const [disabled, enabled] = [await look(`disabled-${name}`), await look(`enabled-${name}`)];
    await page.getByTestId(`disabled-${name}`).hover({ force: true });
    expect(await page.getByTestId(`disabled-${name}`).evaluate((element) => element.matches(':hover'))).toBe(true);
    expect(await look(`disabled-${name}`), `${name}, disabled, under the pointer`).toEqual(disabled);
    if (process.env.HOVER_CAPTURE_DIR) await page.screenshot({ path: `${process.env.HOVER_CAPTURE_DIR}/hover-${name}.png`, clip: { x: 40, y: 40, width: 850, height: 150 } });
    await page.getByTestId(`enabled-${name}`).hover();
    expect(await look(`enabled-${name}`), `${name}, enabled, under the pointer`).not.toEqual(enabled);
  }
});
