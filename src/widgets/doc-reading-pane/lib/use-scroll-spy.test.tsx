import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { useDocReadingScrollSpy } from './use-scroll-spy';

function Reader() {
  const { articleScrollRef, activeHeadingSlug } = useDocReadingScrollSpy('wiki/short', 'vault');
  return (
    <>
      <output>{activeHeadingSlug ?? 'none'}</output>
      <div data-testid="pane" ref={articleScrollRef}>
        <h2 id="first">First</h2>
        <h2 id="last">Last</h2>
      </div>
    </>
  );
}

function marked(scroll: { top: number; client: number; height: number }) {
  // Headings sit below the 32px baseline, so only the bottom clamp can mark one.
  vi.spyOn(HTMLHeadingElement.prototype, 'getBoundingClientRect').mockReturnValue({ top: 100 } as DOMRect);
  render(<Reader />);
  const pane = screen.getByTestId('pane');
  Object.defineProperties(pane, {
    scrollTop: { value: scroll.top }, clientHeight: { value: scroll.client }, scrollHeight: { value: scroll.height },
  });
  // One frame collects the headings, the next marks one.
  act(() => { vi.runAllTimers(); });
  return screen.getByRole('status').textContent;
}

describe('the section an outline marks', () => {
  beforeEach(() => { vi.useFakeTimers({ toFake: ['requestAnimationFrame', 'cancelAnimationFrame'] }); });
  afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

  it('marks none in a document that fits its pane: it is at its top, not its end', () => {
    expect(marked({ top: 0, client: 800, height: 800 })).toBe('none');
  });

  it('marks the last section once scrolled to the end, though it never passes the baseline', () => {
    expect(marked({ top: 400, client: 800, height: 1200 })).toBe('last');
  });
});
