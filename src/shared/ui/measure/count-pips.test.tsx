import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { CountPips, PIPS_SHOWN, pipCount } from './count-pips';

afterEach(cleanup);

describe('pipCount', () => {
  it('draws the room left under the limit hollow, with no divider', () => {
    expect(pipCount(3, 13)).toEqual({ within: 3, over: 0, empty: 9, dividerAt: null, more: 0 });
    expect(pipCount(3, 6)).toEqual({ within: 3, over: 0, empty: 3, dividerAt: null, more: 0 });
  });

  it('puts a divider at the limit once the count passes it, the pips past it over, and the rest as +n', () => {
    expect(pipCount(8, 6)).toEqual({ within: 6, over: 2, empty: 0, dividerAt: 6, more: 0 });
    expect(pipCount(14, 6)).toEqual({ within: 6, over: PIPS_SHOWN - 6, empty: 0, dividerAt: 6, more: 2 });
  });

  it('draws a count exactly at its limit full, with nothing over', () => {
    expect(pipCount(6, 6)).toEqual({ within: 6, over: 0, empty: 0, dividerAt: null, more: 0 });
  });
});

describe('CountPips', () => {
  it('paints within, over and the divider with tokens, and says the count past the pips', () => {
    const { container } = render(<CountPips count={14} limit={6} />);
    const classes = [...container.querySelectorAll('path')].map(path => path.getAttribute('class'));
    expect(classes).toEqual([
      'fill-[color:var(--workshop-level-fill)]',
      'fill-[color:var(--workshop-watch)]',
      'fill-[color:var(--color-text-tertiary)]',
    ]);
    expect(container.textContent).toBe('+2');
    expect(container.querySelector('svg')?.getAttribute('style')).toContain('var(--workshop-pip-size)');
  });

  it("draws the room under the limit as hollow marks, up to the pips shown", () => {
    const { container } = render(<CountPips count={3} limit={13} />);
    const hollow = container.querySelector('path[fill="none"]');
    expect(hollow?.getAttribute('class')).toBe('stroke-[color:var(--color-text-quaternary)]');
    expect(hollow?.getAttribute('d')?.match(/M/g)).toHaveLength(PIPS_SHOWN - 3);
  });
});
