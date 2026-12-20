import { act, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { EXIT_WINDOW_MS, useHeldValue } from '@/shared/lib/render-timing/use-presence';
import { Surface } from './surface';

/** What `Surface` remembers for every caller, pinned so a refactor cannot drop it silently. */
describe('Surface', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('makes the exiting frame inert and unclickable', () => {
    // Otherwise the exiting surface swallows a click meant for what is under it.
    const { rerender } = render(<Surface open>내용</Surface>);
    const entered = screen.getByText('내용');
    expect(entered).not.toHaveAttribute('inert');
    expect(entered).not.toHaveClass('pointer-events-none');

    act(() => rerender(<Surface open={false}>내용</Surface>));
    const exiting = screen.getByText('내용');
    expect(exiting).toHaveAttribute('inert');
    expect(exiting).toHaveClass('pointer-events-none');
  });
});

describe('useHeldValue keeps content through the exit window', () => {
  beforeEach(() => vi.useFakeTimers());
  afterEach(() => {
    vi.runOnlyPendingTimers();
    vi.useRealTimers();
  });

  it('holds an object whose identity changes every render by its key without looping', () => {
    /*
     * A consumer model rebuilt every render must not loop the holder (React #301); this passes
     * a fresh object each render.
     */
    function Unstable({ id }: { id: string | null }) {
      const model = id ? { id, label: `모델 ${id}` } : null; // a new object every render
      const held = useHeldValue(model, id);
      return (
        <Surface open={id !== null}>
          <span data-testid="body">{held?.label ?? '(비어 있음)'}</span>
        </Surface>
      );
    }
    const { rerender } = render(<Unstable id="a" />);
    // Re-rendering with the same id must not loop.
    act(() => rerender(<Unstable id="a" />));
    act(() => rerender(<Unstable id="a" />));
    expect(screen.getByTestId('body')).toHaveTextContent('모델 a');

    act(() => rerender(<Unstable id={null} />));
    expect(screen.getByTestId('body')).toHaveTextContent('모델 a');
    act(() => void vi.advanceTimersByTime(EXIT_WINDOW_MS + 10));
    expect(screen.queryByTestId('body')).toBeNull();
  });
});
