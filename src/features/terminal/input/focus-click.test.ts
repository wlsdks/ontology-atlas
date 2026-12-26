import { describe, expect, it } from 'vitest';

import { isFocusOnlyPress } from './focus-click';

describe('isFocusOnlyPress', () => {
  it('swallows the press that focuses a terminal whose program asked for mouse reports', () => {
    expect(isFocusOnlyPress({ terminalFocused: false, mouseTracking: true, forcesSelection: false })).toBe(true);
  });

  it('reports presses once the terminal has focus', () => {
    expect(isFocusOnlyPress({ terminalFocused: true, mouseTracking: true, forcesSelection: false })).toBe(false);
  });

  it('leaves the press alone when no program listens or it starts a forced selection', () => {
    expect(isFocusOnlyPress({ terminalFocused: false, mouseTracking: false, forcesSelection: false })).toBe(false);
    expect(isFocusOnlyPress({ terminalFocused: false, mouseTracking: true, forcesSelection: true })).toBe(false);
  });
});
