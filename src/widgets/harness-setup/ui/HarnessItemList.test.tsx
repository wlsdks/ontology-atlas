import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

import { moveInPane } from './HarnessItemList';

const KEYS = ['a', 'b', 'c', 'd'];

function renderPane(onMove: (key: string) => void) {
  render(
    <div role="listbox" onKeyDown={(event) => moveInPane(event, onMove)}>
      {KEYS.map((key) => (
        <button key={key} type="button" role="option" aria-selected={false} data-option-key={key}>
          {key}
        </button>
      ))}
    </div>,
  );
  return screen.getAllByRole('option');
}

describe('moveInPane', () => {
  it.each([
    ['ArrowDown', 1, 2],
    ['ArrowDown', 3, 3],
    ['ArrowUp', 0, 0],
    ['Home', 2, 0],
    ['End', 0, 3],
  ] as const)('moves %s from %i to %i among four options', (key, from, to) => {
    const onMove = vi.fn();
    const options = renderPane(onMove);
    fireEvent.keyDown(options[from]!, { key });
    expect(onMove).toHaveBeenCalledWith(KEYS[to]);
    expect(options[to]).toHaveFocus();
  });

  it('leaves the selection alone for a key that does not move', () => {
    const onMove = vi.fn();
    const options = renderPane(onMove);
    fireEvent.keyDown(options[1]!, { key: 'Enter' });
    expect(onMove).not.toHaveBeenCalled();
  });
});
