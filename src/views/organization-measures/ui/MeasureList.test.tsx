import { fireEvent, render, screen } from '@testing-library/react';
import { useState } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it } from 'vitest';

import koMessages from '../../../../messages/ko.json';
import type { OrganizationMeasure, OrganizationMeasures } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import { MeasureList } from './MeasureList';

const measure = (name: string, kind: OrganizationMeasure['verdict']['kind']): OrganizationMeasure => ({
  name,
  counted: null,
  unit: 'days',
  target: { bound: 'at_most', value: 10, judged: null, basis: 'written', by: null, byTitle: null, when: '2026-10-05', source: 's.md', quote: 'q' },
  readings: [{ value: 14, when: '2026-10-06', basis: 'said', by: null, byTitle: null, sample: null, source: 's.md', quote: 'q', baseline: true }],
  definitionChanges: [],
  verdict: { kind, reading: 0 },
  cautions: [],
});

const MEASURES: OrganizationMeasures = {
  goals: [
    { slug: 'organization/goals/faster', title: 'Faster', measures: [measure('days to decide', 'not-yet'), measure('reopened', 'not-met')] },
    { slug: 'organization/goals/fewer-errors', title: 'Fewer errors', measures: [measure('wrong account', 'met')] },
  ],
  goalsWithout: [{ slug: 'organization/goals/payouts', title: 'Hold payouts' }],
};

function List({ onAddMeasure }: { onAddMeasure?: (goal: { slug: string; title: string }) => void }) {
  const [selected, setSelected] = useState<string | null>('organization/goals/faster#days to decide');
  return (
    <IntlProvider locale="ko" messages={koMessages}>
      <p data-testid="selected">{selected}</p>
      <MeasureList measures={MEASURES} selected={selected} onSelect={setSelected} onAddMeasure={onAddMeasure} today="2026-12-05" amount={(value, unit) => `${value} ${unit}`} />
    </IntlProvider>
  );
}

describe('the list of measures', () => {
  it('moves the selection and the focus with the arrow keys, across goals, and stops at either end', () => {
    render(<List />);
    const rows = screen.getAllByTestId('measure-row');
    rows[0].focus();
    fireEvent.keyDown(rows[0], { key: 'ArrowDown' });
    fireEvent.keyDown(document.activeElement!, { key: 'ArrowDown' });
    expect(screen.getByTestId('selected').textContent).toBe('organization/goals/fewer-errors#wrong account');
    expect(document.activeElement).toBe(rows[2]);
    fireEvent.keyDown(rows[2], { key: 'ArrowDown' });
    expect(screen.getByTestId('selected').textContent).toBe('organization/goals/fewer-errors#wrong account');
    fireEvent.keyDown(rows[2], { key: 'Home' });
    expect(document.activeElement).toBe(rows[0]);
    fireEvent.keyDown(rows[0], { key: 'ArrowUp' });
    expect(screen.getByTestId('selected').textContent).toBe('organization/goals/faster#days to decide');
  });

  it('leaves the selection where it is for a key that moves nothing', () => {
    render(<List />);
    const [first] = screen.getAllByTestId('measure-row');
    fireEvent.keyDown(first, { key: 'ArrowRight' });
    expect(screen.getByTestId('selected').textContent).toBe('organization/goals/faster#days to decide');
    expect(first.getAttribute('aria-current')).toBe('true');
  });

  it('lists the goals without a measure last, each with the action that gives it its first measure', () => {
    const asked: { slug: string; title: string }[] = [];
    render(<List onAddMeasure={(goal) => asked.push(goal)} />);
    expect(screen.getByTestId('measure-goals-without').textContent).toContain('Hold payouts');
    expect(screen.getAllByTestId('measure-row')).toHaveLength(3);
    fireEvent.click(screen.getByTestId('measure-goal-add'));
    expect(asked).toEqual([{ slug: 'organization/goals/payouts', title: 'Hold payouts' }]);
  });

  it('offers no first measure while no folder can be written', () => {
    render(<List />);
    expect(screen.getByTestId('measure-goal-add')).toHaveProperty('disabled', true);
  });
});
