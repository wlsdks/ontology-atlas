import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';

import koMessages from '../../../../../messages/ko.json';
import { DeliverableList } from './DeliverableList';

function renderList(listRead: Parameters<typeof DeliverableList>[0]['listRead'], onReadAgain = () => undefined) {
  render(
    <IntlProvider locale="ko" messages={koMessages}>
      <DeliverableList
        items={[]}
        documents={new Map()}
        selection={{ kind: 'report' }}
        onSelect={() => undefined}
        writing={null}
        writeBlocked={null}
        onWrite={() => undefined}
        today="2026-12-05"
        listRead={listRead}
        onReadAgain={onReadAgain}
      />
    </IntlProvider>,
  );
}

describe('the deliverables list before and after its read', () => {
  it('waits, not empty, while the first read runs: no kind to write is offered', () => {
    renderList({ state: 'reading' });
    expect(screen.getByTestId('deliverable-list-reading').textContent).toBe('산출물을 읽는 중…');
    expect(screen.queryAllByTestId('deliverable-kind-row')).toHaveLength(0);
  });

  it('says why a failed read failed and reads again on Read again', () => {
    const readAgain = vi.fn();
    renderList({ state: 'failed', reason: 'the folder moved' }, readAgain);
    expect(screen.getByTestId('deliverable-list-failed').textContent).toContain('the folder moved');
    expect(screen.queryAllByTestId('deliverable-kind-row')).toHaveLength(0);
    fireEvent.click(screen.getByTestId('deliverable-list-read-again'));
    expect(readAgain).toHaveBeenCalledTimes(1);
  });

  it('offers the three kinds only once a read found none', () => {
    renderList({ state: 'read' });
    expect(screen.getAllByTestId('deliverable-kind-row').map((row) => row.getAttribute('data-kind'))).toEqual(['scope', 'field-note', 'weekly']);
  });
});
