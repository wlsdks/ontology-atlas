import { act, render } from '@testing-library/react';
import { useRef } from 'react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { RELEASE_AFTER_MS, useListHold } from './use-list-hold';

const report = vi.fn();

function List({ button }: { button: boolean }) {
  const list = useRef<HTMLElement>(null);
  const { held, handlers } = useListHold(list, report);
  return <section ref={list} data-held={held} {...handlers}>{button ? <button type="button">Allow</button> : null}</section>;
}

const drawn = () => {
  const view = render(<List button />);
  return { ...view, list: view.container.querySelector('section')!, held: () => view.container.querySelector('section')!.dataset.held };
};
const wait = (ms: number) => act(() => vi.advanceTimersByTime(ms));

describe('useListHold', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => vi.useRealTimers());

  it('lets go a second after the pointer leaves, also when what it was over has been removed', () => {
    const { list, held, rerender } = drawn();
    act(() => void list.dispatchEvent(new Event('pointerenter')));
    expect(held()).toBe('true');
    rerender(<List button={false} />);
    // A browser sends the list this leave and no `pointerout`, which React's own event is made from.
    act(() => void list.dispatchEvent(new Event('pointerleave')));
    wait(RELEASE_AFTER_MS - 1);
    expect(held()).toBe('true');
    wait(1);
    expect(held()).toBe('false');
    expect(report).toHaveBeenLastCalledWith(false);
  });

  it('lets go when the focused button leaves the page without a blur', async () => {
    const { list, held, rerender } = drawn();
    act(() => list.querySelector('button')!.focus());
    expect(held()).toBe('true');
    rerender(<List button={false} />);
    await act(async () => {});
    wait(RELEASE_AFTER_MS);
    expect(held()).toBe('false');
  });
});
