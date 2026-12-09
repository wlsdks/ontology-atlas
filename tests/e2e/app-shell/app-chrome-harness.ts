import { expect, type Locator, type Page } from '@playwright/test';

export async function openSwitcher(page: Page, chip: Locator = page.getByTestId('vault-switch-chip')) {
  await chip.click();
  const popover = page.getByTestId('vault-switch-popover');
  await expect(popover).toBeVisible();
  await expect
    .poll(() => popover.evaluate((el) => Number(getComputedStyle(el).opacity)))
    .toBe(1);
  return popover;
}

/**
 * macOS WebKit, the installed app's engine, does not focus a pressed button: the press focuses the
 * button's nearest focusable ancestor (the route's `<main tabindex="-1">`), or clears focus when
 * there is none. Chromium focuses the button itself, so a Chromium run reproduces WebKit's rule for
 * the next press; WebKit applies it natively.
 */
export async function nextPressFocusesLikeWebKit(page: Page) {
  if (page.context().browser()?.browserType().name() === 'webkit') return;
  await page.evaluate(() => {
    const FOCUSABLE = '[tabindex], a[href], input, select, textarea, summary, [contenteditable="true"]';
    window.addEventListener(
      'mousedown',
      (event) => {
        const button = event.target instanceof Element ? event.target.closest('button') : null;
        if (!button) return;
        event.preventDefault();
        const host = button.parentElement?.closest<HTMLElement>(FOCUSABLE);
        if (host) host.focus({ preventScroll: true });
        else if (document.activeElement instanceof HTMLElement) document.activeElement.blur();
      },
      { capture: true, once: true },
    );
  });
}

type SwitcherRecord = { flips: string[]; done: boolean };

/**
 * From now on, every flip of the chip's `aria-expanded` (each commit, not each frame) until the
 * popover has been gone for eight frames running, so a close that reopens cannot slip between two
 * assertions.
 */
export async function recordSwitcherToggles(chip: Locator) {
  await chip.evaluate((node) => {
    const record: SwitcherRecord = { flips: [], done: false };
    (window as unknown as { __switcherRecord: SwitcherRecord }).__switcherRecord = record;
    const observer = new MutationObserver(() => {
      record.flips.push(node.getAttribute('aria-expanded') ?? 'none');
    });
    observer.observe(node, { attributes: true, attributeFilter: ['aria-expanded'] });
    let goneFor = 0;
    const tick = () => {
      goneFor = document.querySelector('[data-testid="vault-switch-popover"]') ? 0 : goneFor + 1;
      if (goneFor >= 8) {
        record.done = true;
        observer.disconnect();
        return;
      }
      requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
}

/** The recorded flips once the popover has stayed gone, or as soon as the chip says it reopened. */
export async function switcherToggles(page: Page): Promise<string[]> {
  await page.waitForFunction(() => {
    const record = (window as unknown as { __switcherRecord: SwitcherRecord }).__switcherRecord;
    return record.done || record.flips.at(-1) === 'true';
  });
  return page.evaluate(() => (window as unknown as { __switcherRecord: SwitcherRecord }).__switcherRecord.flips);
}
