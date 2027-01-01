import { fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it } from 'vitest';

import en from '../../../../../../messages/en.json';

import { groupEvents } from '../../group-events';
import { TranscriptRows } from './TranscriptRows';

const NONE: ReadonlySet<string> = new Set();
const items = groupEvents([{ kind: 'agent', id: 'a-1', text: 'TOKEN=abc123', shown: 'TOKEN=••••' }]);
const panel = (seen: boolean) => (
  <IntlProvider locale="en" messages={en}>
    <TranscriptRows
      items={items} busy={false} seen={seen} markdownComponents={{}} noticeActions={null} liveToolIds={NONE} leftToolIds={NONE}
      silent={false} awaitingToolId={null} declinedToolIds={NONE} stoppedToolIds={NONE} thoughts={{ byTurnEnd: new Map(), lastTurn: [] }}
      answerFold={null} foldedAnswerIds={NONE} keepPlace={() => {}} underTurn={() => null}
    />
  </IntlProvider>
);

it('masks an answer again that was shown as it was written, once the panel was put away', () => {
  const { container, rerender } = render(panel(true));
  fireEvent.click(screen.getByRole('button', { name: 'Show original' }));
  expect(container).toHaveTextContent('TOKEN=abc123');
  rerender(panel(false));
  rerender(panel(true));
  expect(container).toHaveTextContent('TOKEN=••••');
  expect(container).not.toHaveTextContent('abc123');
});
