import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { createMemoryHistory, createRootRoute, createRouter, RouterProvider } from '@tanstack/react-router';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { useKeptScroll } from './use-kept-scroll';

/** jsdom lays nothing out, so each row stands for 100px of the scroller's height. */
const elsewhere = () => true;

function Rows({ name, count, landsElsewhere }: { name: string | null; count: number; landsElsewhere?: () => boolean }) {
  const kept = useKeptScroll(name, undefined, landsElsewhere);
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

  it('stays out of the way of an arrival that names its own place, and keeps the place it goes to', () => {
    const first = render(<Rows name="linked" count={20} />);
    scrollTo(700);
    first.unmount();
    const linked = render(<Rows name="linked" count={20} landsElsewhere={elsewhere} />);
    expect(scroller().scrollTop).toBe(0);
    scrollTo(300);
    linked.unmount();
    render(<Rows name="linked" count={20} />);
    expect(scroller().scrollTop).toBe(300);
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

  it('opens each document of one column at its own place, whatever the router kept of the one before', async () => {
    vi.stubGlobal('scrollTo', () => undefined);
    const root = createRootRoute({
      validateSearch: ({ part }: Record<string, unknown>) => ({ part: part === 'long' ? 'long' : 'first' }),
      component: function Column() {
        const { part } = root.useSearch() as { part: string };
        return <Rows key={part} name={`column "${part}"`} count={60} />;
      },
    });
    const router = createRouter({ routeTree: root, history: createMemoryHistory({ initialEntries: ['/?part=first'] }), scrollRestoration: true });
    await act(async () => void render(<RouterProvider router={router} />));
    const open = (part: string) => act(async () => void (await router.navigate({ to: '/', search: { part } } as never)));
    await open('long');
    scrollTo(3000);
    await open('first');
    expect(scroller().scrollTop).toBe(0);
    scrollTo(200);
    await open('long');
    expect(scroller().scrollTop).toBe(3000);
    await act(async () => router.history.back());
    expect(scroller().scrollTop).toBe(200);
    vi.unstubAllGlobals();
  });
});
