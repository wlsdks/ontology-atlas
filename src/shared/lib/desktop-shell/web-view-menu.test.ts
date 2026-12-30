// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it } from 'vitest';

import { hideIdleWebViewMenu } from './web-view-menu';

let stop = () => {};
beforeEach(() => {
  document.body.innerHTML = '<p>words</p><button>press</button><input /><div class="xterm"><canvas></canvas></div><a href="https://example.com">out</a><a href="/ko/git/">in</a>';
  stop = hideIdleWebViewMenu();
});
afterEach(() => {
  stop();
  getSelection()?.removeAllRanges();
});

const isHiddenOn = (selector: string) =>
  !document.querySelector(selector)!.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true }));

describe('hideIdleWebViewMenu', () => {
  it.each([['p', true], ['button', true], ['a[href^="/"]', true], ['input', false], ['.xterm canvas', false], ['a[href^="https"]', false]])('on %s hides the menu: %s', (selector, isHidden) => {
    expect(isHiddenOn(selector)).toBe(isHidden);
  });

  it('keeps it over selected words, for Copy', () => {
    getSelection()!.selectAllChildren(document.querySelector('p')!);
    expect(isHiddenOn('p')).toBe(false);
    expect(isHiddenOn('button')).toBe(true);
  });
});
