import { describe, expect, it } from 'vitest';
import { librarySelectionFocusTarget } from './library-selection';

describe('leaving a page', () => {
  const drawn = (element: HTMLElement) => {
    element.getClientRects = () => [new DOMRect(0, 0, 10, 10)] as unknown as DOMRectList;
    return element;
  };

  it('lands on the home row the index shows, and on the reader while the index is folded', () => {
    const reader = document.createElement('div');
    const column = document.createElement('aside');
    const homeRow = drawn(document.createElement('button'));
    column.append(homeRow);
    document.body.append(reader, column);
    try {
      const leave = { selected: null, reader, homeRow };
      expect(librarySelectionFocusTarget(leave)).toBe(homeRow);
      expect(librarySelectionFocusTarget({ ...leave, selected: { kind: 'wiki' } })).toBe(reader);
      column.setAttribute('inert', '');
      expect(librarySelectionFocusTarget(leave)).toBe(reader);
    } finally {
      reader.remove();
      column.remove();
    }
  });
});
