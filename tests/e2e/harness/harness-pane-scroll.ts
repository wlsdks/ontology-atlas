import type { Locator, Page } from "@playwright/test";

/**
 * From 1040 a Harness tab is two panes that scroll on their own: the list pane and the inspector's
 * body (`HarnessPanes`). Below it the tab panel is the one scroller. Nothing else may scroll.
 */
const PANE_SCROLLERS = '[data-harness-pane="list"], [data-inspector-body]';

/** Every element under the tab panel that scrolls on its own, other than the two panes. */
export async function innerScrollers(page: Page): Promise<string[]> {
  return page.getByTestId("harness-scroll").evaluate(
    (root, panes) =>
      [...root.querySelectorAll<HTMLElement>("*")]
        .filter((node) => {
          if (node.matches(panes)) return false;
          const style = getComputedStyle(node);
          const scrollsY = /auto|scroll/.test(style.overflowY) && node.scrollHeight > node.clientHeight + 1;
          const scrollsX = /auto|scroll/.test(style.overflowX) && node.scrollWidth > node.clientWidth + 1;
          return scrollsY || scrollsX;
        })
        .map((node) => `${node.tagName.toLowerCase()}.${node.className.toString().slice(0, 80)}`),
    PANE_SCROLLERS,
  );
}

/** What scrolls the list: the list pane from 1040, the tab panel under it. */
export async function listScroller(page: Page): Promise<Locator> {
  const pane = page.locator('[data-harness-pane="list"]');
  const docked = (await pane.count()) > 0 && (await pane.first().evaluate((node) => /auto|scroll/.test(getComputedStyle(node).overflowY)));
  return docked ? pane.first() : page.getByTestId("harness-scroll");
}

/** Scrolls the list to its end. */
export async function scrollListToEnd(page: Page): Promise<void> {
  await (await listScroller(page)).evaluate((node) => node.scrollTo({ top: node.scrollHeight }));
}
