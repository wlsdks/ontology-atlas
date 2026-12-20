import { cleanup, render } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';

import { SessionTally, sessionTallyFits } from './session-tally';

afterEach(cleanup);

describe('SessionTally', () => {
  it('draws 4 of 12 as four warning cells then eight neutral cells, each group under its label', () => {
    const { container } = render(<SessionTally count={4} total={12} overLabel="Long sessions" restLabel="The rest" caption="One cell is one session" />);
    const tally = container.querySelector('[data-session-tally]');
    expect(tally).toHaveAttribute('data-session-tally', '4/12');
    const cells = [...container.querySelectorAll('[data-tally-cell]')].map((cell) => cell.getAttribute('data-tally-cell'));
    expect(cells).toEqual([...Array(4).fill('over'), ...Array(8).fill('rest')]);
    expect(tally).toHaveTextContent('Long sessions 4The rest 8One cell is one session');
  });

  it('draws nothing past 24 sessions, so the caller says it in a sentence', () => {
    const { container } = render(<SessionTally count={4} total={25} overLabel="Long sessions" restLabel="The rest" />);
    expect(container.querySelector('[data-session-tally]')).toBeNull();
    expect([sessionTallyFits(4, 24), sessionTallyFits(4, 25), sessionTallyFits(0, 0), sessionTallyFits(null, 12)]).toEqual([true, false, false, false]);
  });
});
