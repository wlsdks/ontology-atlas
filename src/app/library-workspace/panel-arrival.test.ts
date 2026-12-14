import { readFileSync } from 'node:fs';
import path from 'node:path';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { fadeIn, tokenMs } from './panel-arrival';

afterEach(() => {
  document.body.innerHTML = '';
  vi.restoreAllMocks();
});

describe('tokenMs', () => {
  it('reads a duration token whether the browser returns seconds or milliseconds', () => {
    expect(tokenMs('.18s')).toBe(180);
    expect(tokenMs(' 120ms ')).toBe(120);
    expect(tokenMs('')).toBe(0);
  });
});

describe('fadeIn', () => {
  it('animates opacity only, on the named token and the entry curve', () => {
    const host = document.createElement('div');
    host.style.setProperty('--motion-base', '180ms');
    host.style.setProperty('--motion-ease', 'cubic-bezier(0.25, 0.1, 0.25, 1)');
    document.body.append(host);
    const animate = vi.fn();
    host.animate = animate as unknown as HTMLElement['animate'];
    fadeIn(host, '--motion-base');
    expect(animate).toHaveBeenCalledWith([{ opacity: 0 }, { opacity: 1 }], {
      duration: 180,
      easing: 'cubic-bezier(0.25, 0.1, 0.25, 1)',
    });
  });
});

describe('the tab panel enter', () => {
  it('fades a whole pane without travel, so it never becomes the containing block of a fixed popover', () => {
    const css = readFileSync(path.join(__dirname, 'library-workspace.module.css'), 'utf8');
    const keyframes = css.slice(css.indexOf('@keyframes libraryPanelIn'));
    expect(keyframes).toContain('opacity');
    expect(keyframes).not.toMatch(/transform|translate|scale/);
  });
});
