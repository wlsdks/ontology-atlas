import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { useKeptScroll } from './use-kept-scroll';

/** jsdom lays nothing out, so each row stands for 100px of the scroller's height. */
function Rows({ name, count }: { name: string | null; count: number }) {
  const kept = useKeptScroll(name);
  return (
    <div
      data-testid="scroller"
      ref={(node) => {
        if (node) {
          Object.defineProperty(node, 'clientHeight', { configurable: true, value: 100 });
          Object.defineProperty(node, 'scrollHeight', { configurable: true, get: () => node.childElementCount * 100 });
        }
        return kept(node);
      }}
    >
      {Array.from({ length: count }, (_, index) => <p key={index}>{index}</p>)}
    </div>
  );
}

const scroller = () => screen.getByTestId('scroller');
const scrollTo = (top: number) => {
  scroller().scrollTop = top;
  fireEvent.scroll(scroller());
};

describe('a scroller that keeps its place', () => {
  afterEach(cleanup);

  it('stands where it was left when its screen comes back', () => {
    const first = render(<Rows name="one" count={20} />);
    scrollTo(700);
    first.unmount();
    render(<Rows name="one" count={20} />);
    expect(scroller().scrollTop).toBe(700);
  });

  it('waits for rows that arrive after the screen does', async () => {
    const first = render(<Rows name="late" count={20} />);
    scrollTo(700);
    first.unmount();
    const { rerender } = render(<Rows name="late" count={0} />);
    expect(scroller().scrollTop).toBe(0);
    await act(async () => rerender(<Rows name="late" count={20} />));
    expect(scroller().scrollTop).toBe(700);
  });

  it('never moves the scroller back under a person who has moved it', async () => {
    const first = render(<Rows name="moved" count={20} />);
    scrollTo(700);
    first.unmount();
    const { rerender } = render(<Rows name="moved" count={3} />);
    fireEvent.wheel(scroller());
    scrollTo(100);
    await act(async () => rerender(<Rows name="moved" count={20} />));
    expect(scroller().scrollTop).toBe(100);
  });

  it('keeps each key its own place, and none for a null key', () => {
    const first = render(<Rows name="a" count={20} />);
    scrollTo(700);
    first.unmount();
    const other = render(<Rows name="b" count={20} />);
    expect(scroller().scrollTop).toBe(0);
    other.unmount();
    const none = render(<Rows name={null} count={20} />);
    scrollTo(300);
    none.unmount();
    render(<Rows name={null} count={20} />);
    expect(scroller().scrollTop).toBe(0);
  });
});
