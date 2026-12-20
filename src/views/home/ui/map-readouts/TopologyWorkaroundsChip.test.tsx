import { act, cleanup, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it } from 'vitest';

import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';

import type { WorkaroundsChip } from '../../lib/workarounds/lens-marks';
import { TopologyWorkaroundsChip } from './TopologyWorkaroundsChip';

afterEach(cleanup);

const chip = (direction: 'up' | 'down' | 'same', amount: number): WorkaroundsChip => ({
  kind: 'count',
  count: 12,
  change: { direction, amount, since: '2026-10-25' },
  fixesWaiting: 0,
});

function show(value: WorkaroundsChip, locale: 'en' | 'ko' = 'en') {
  render(
    <IntlProvider locale={locale} messages={locale === 'en' ? en : ko} timeZone="Asia/Seoul">
      <TopologyWorkaroundsChip chip={value} open={false} onToggle={() => {}} />
    </IntlProvider>,
  );
  return screen.getByTestId('workarounds-chip');
}

describe('the workarounds chip', () => {
  it('names the net change against its dated base, a rise in the warning ink', () => {
    expect(show(chip('up', 3))).toHaveTextContent('12 workarounds · +3 since Oct 25');
    expect(screen.getByTestId('workarounds-chip-change').className).toContain('--color-status-warning');
    cleanup();
    expect(show(chip('up', 3), 'ko')).toHaveTextContent('우회 코드 12곳 · 10월 25일보다 +3');
  });

  it('shows a fall with a minus sign in the success ink', () => {
    expect(show(chip('down', 2))).toHaveTextContent('12 workarounds · −2 since Oct 25');
    expect(screen.getByTestId('workarounds-chip-change').className).toContain('--color-success');
  });

  it('says in its label that the change is added minus removed and that fewer is better', async () => {
    const up = show(chip('up', 3));
    act(() => up.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent('12 workarounds now, 3 more than on Oct 25 (added minus removed). Fewer is better. Press to see where they are on the map.');
    cleanup();
    const same = show(chip('same', 0), 'ko');
    act(() => same.focus());
    expect(await screen.findByRole('tooltip')).toHaveTextContent('10월 25일과 같아요');
  });
});
