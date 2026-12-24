import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { RunningAgent, RunningAsk } from '@/shared/lib/work-status/signals/running-board';

import en from '../../../../../messages/en.json';
import { monitorOf, sessionOf } from '../../model/monitor.fixture';
import type { ListRow } from '../sessions/list-layout';
import { WorkList } from './WorkList';
import type { WorkRow } from './work-rows';

const outside: RunningAsk = { kind: 'outside', tool: 'claudeCode', waitsFor: 'approval', terminal: null, folder: '/sample/repo', question: 'Go on?', push: null, step: null, sinceMs: 0 };
const atlas: RunningAsk = { kind: 'atlas', waitKey: 's:1', question: { kind: 'command' }, line: null, command: 'ls', path: null, notCommitted: null, choices: ['allow_once', 'reject_once'], openThere: false, sinceMs: 0 };
const waiting = (number: number, ask: RunningAsk): ListRow => ({ ...sessionOf(number, { group: 'needsYou', state: ask.kind === 'atlas' ? 'asks' : 'waitingApproval', ask } satisfies Partial<RunningAgent>), group: 'needsYou' });
const taskRow = (session: ListRow | null): WorkRow => ({ kind: 'task', key: startedTask.id, task: startedTask, session });

function drawList(rows: WorkRow[], onAnswerThere = vi.fn()) {
  const monitor = monitorOf();
  const claimFocus = vi.fn(() => true);
  const list = (shown: WorkRow[]) => (
    <IntlProvider locale="en" messages={en}>
      <WorkList
        ref={null}
        monitor={{ ...monitor, actions: { ...monitor.actions, claimFocus } }}
        list={{ rows: shown, elsewhere: [] }}
        chosen={null}
        isNewShown={false}
        endedAtMs={{}}
        nameOf={(row) => row.key}
        hueOf={() => null}
        notice={null}
        onNew={vi.fn()}
        onChoose={vi.fn()}
        onAnswerThere={onAnswerThere}
        onElsewhere={vi.fn()}
      />
    </IntlProvider>
  );
  const { rerender } = render(list(rows));
  return { show: (next: WorkRow[]) => rerender(list(next)), onAnswerThere };
}

afterEach(cleanup);

it('never moves the focus to a request that arrives, though nothing else holds it', () => {
  const { show } = drawList([taskRow(null)]);
  show([{ kind: 'session', key: 'k2', session: waiting(2, atlas) }, taskRow(null)]);
  expect(screen.getByTestId('running-ask-deny')).toBeVisible();
  expect(document.body).toHaveFocus();
});

it('leads to the terminal Atlas holds, and only names one it does not', () => {
  const { show, onAnswerThere } = drawList([taskRow(waiting(1, outside))]);
  fireEvent.click(screen.getByTestId('running-ask-answer-there'));
  expect(onAnswerThere).toHaveBeenCalledOnce();
  show([taskRow(waiting(1, { ...outside, terminal: 'ghostty' } as RunningAsk))]);
  expect(screen.queryByTestId('running-ask-answer-there')).toBeNull();
  expect(screen.getByTestId('running-ask-where')).toHaveTextContent('Ghostty');
});
