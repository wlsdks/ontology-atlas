import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { DoorPlaceLine } from './DoorPlaceLine';

/**
 * The cut the line draws comes from widths it measures, and it measures again when the glyphs
 * change width while the line stands still (a font that loads after the first fit). jsdom has no
 * layout, so each character is drawn `glyph` wide here and the line is `LINE` wide; the fitting rule
 * itself is `place-fit.test.ts`.
 */

const LINE = 200;
let glyph = 10;
let observers: Array<() => void> = [];

function rangeWidth(this: Range) {
  return { width: (this.endOffset - this.startOffset) * glyph } as DOMRect;
}

beforeEach(() => {
  glyph = 10;
  observers = [];
  vi.stubGlobal(
    'ResizeObserver',
    class {
      constructor(callback: () => void) {
        observers.push(callback);
      }
      observe() {}
      disconnect() {}
    },
  );
  Range.prototype.getBoundingClientRect = rangeWidth as () => DOMRect;
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockImplementation(function (this: HTMLElement) {
    if (this.dataset.testid === 'recent-vault-place') return { width: LINE } as DOMRect;
    return { width: (this.textContent?.length ?? 0) * glyph } as DOMRect;
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  delete (Range.prototype as { getBoundingClientRect?: unknown }).getBoundingClientRect;
});

const place = { shared: '~/projects/inspections/round-four/fixtures/home/', differing: 'client-a' };

describe('DoorPlaceLine', () => {
  it('cuts the shared head to end in its ellipsis, with the differing part right after it', () => {
    render(<DoorPlaceLine place={place} active={false} />);
    const head = screen.getByTestId('recent-vault-place-shared').textContent ?? '';
    // 200 wide, 'client-a' takes 80: 11 characters and the ellipsis fill the 120 left.
    expect(head).toBe(`${place.shared.slice(0, 11)}…`);
    expect(screen.getByTestId('recent-vault-place-shared').nextElementSibling).toBe(screen.getByTestId('recent-vault-place-differing'));
  });

  it('refits the cut when the glyphs change width while the line stands still', () => {
    render(<DoorPlaceLine place={place} active={false} />);
    const before = screen.getByTestId('recent-vault-place-shared').textContent;
    glyph = 8;
    act(() => observers.forEach((fit) => fit()));
    const after = screen.getByTestId('recent-vault-place-shared').textContent ?? '';
    expect(after).not.toBe(before);
    // 200 - 64 = 136 left: 16 characters and the ellipsis.
    expect(after).toBe(`${place.shared.slice(0, 16)}…`);
  });

  it('draws a place with no differing part as one line the box clips', () => {
    render(<DoorPlaceLine place={{ shared: '~/atlas', differing: '' }} active={false} />);
    expect(screen.getByTestId('recent-vault-place-shared')).toHaveTextContent('~/atlas');
    expect(screen.queryByTestId('recent-vault-place-differing')).toBeNull();
  });
});
