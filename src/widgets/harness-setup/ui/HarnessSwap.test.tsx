import { act, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { HarnessSwap } from './HarnessSwap';

const frame = (token: string, current: boolean) => (
  <div data-frame={current ? 'current' : 'leaving'}>
    <p>{token}</p>
    <div className="code" style={{ height: 40, overflow: 'auto' }}>
      <div style={{ height: 400 }} />
    </div>
  </div>
);

/** jsdom has no `AnimationEvent`, so React listens for the prefixed name there. */
function appear(element: Element) {
  act(() => {
    if ('AnimationEvent' in window) fireEvent.animationStart(element);
    else element.dispatchEvent(new Event('webkitAnimationStart', { bubbles: true }));
  });
}

describe('HarnessSwap', () => {
  beforeEach(() => {
    vi.spyOn(window, 'matchMedia').mockImplementation(
      (query: string) =>
        ({
          matches: false,
          media: query,
          onchange: null,
          addEventListener: () => undefined,
          removeEventListener: () => undefined,
          addListener: () => undefined,
          removeListener: () => undefined,
          dispatchEvent: () => false,
        }) as unknown as MediaQueryList,
    );
  });
  afterEach(() => vi.restoreAllMocks());

  it('draws the leaving frame where it was scrolled, not at its top', () => {
    const view = render(<HarnessSwap token="hook" render={frame} />);
    const code = view.container.querySelector<HTMLElement>('.code')!;
    code.scrollTop = 120;
    fireEvent.scroll(code);

    act(() => view.rerender(<HarnessSwap token="script" render={frame} />));

    const leaving = view.container.querySelector<HTMLElement>('.motion-swap-out .code');
    expect(leaving).not.toBeNull();
    expect(leaving!.scrollTop).toBe(120);
    expect(view.container.querySelector<HTMLElement>('.motion-swap-in .code')!.scrollTop).toBe(0);
  });

  it('leaves a frame that was never scrolled at its top', () => {
    const view = render(<HarnessSwap token="hook" render={frame} />);
    act(() => view.rerender(<HarnessSwap token="script" render={frame} />));
    expect(view.container.querySelector<HTMLElement>('.motion-swap-out .code')!.scrollTop).toBe(0);
  });

  it('fades the new frame in only after the old one has faded out', () => {
    const view = render(<HarnessSwap token="hook" render={frame} />);
    expect(view.container.querySelector('.motion-swap-in')!.className).not.toContain('animation-delay');
    act(() => view.rerender(<HarnessSwap token="script" render={frame} />));
    const incoming = view.container.querySelector<HTMLElement>('.motion-swap-in')!;
    expect(incoming.className).toContain('[animation-delay:var(--motion-fast)]');
    expect(view.container.querySelector('.motion-swap-out p')!.textContent).toBe('hook');
  });

  it('never fades out a frame that was passed over before it appeared', () => {
    const view = render(<HarnessSwap token="hook" render={frame} />);
    act(() => view.rerender(<HarnessSwap token="script" render={frame} />));
    // "script" is still waiting out the fade when the next subject comes.
    act(() => view.rerender(<HarnessSwap token="rule" render={frame} />));
    expect(view.container.querySelector('.motion-swap-out p')!.textContent).toBe('hook');
    // Once a frame's fade has begun, it is the one that leaves.
    appear(view.container.querySelector('.motion-swap-in')!);
    act(() => view.rerender(<HarnessSwap token="skill" render={frame} />));
    expect(view.container.querySelector('.motion-swap-out p')!.textContent).toBe('rule');
  });
});
