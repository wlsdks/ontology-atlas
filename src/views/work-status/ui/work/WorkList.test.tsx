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
const atlas: RunningAsk = { kind: 'atlas', waitKey: 's:1', question: { kind: 'command' }, line: null, command: 'ls', path: null, notCommitted: null, choices: ['allow_once', 'reject_once'], openThere: false, folder: null, sinceMs: 0 };
const waiting = (number: number, ask: RunningAsk): ListRow => ({ ...sessionOf(number, { group: 'needsYou', state: ask.kind === 'atlas' ? 'asks' : 'waitingApproval', ask } satisfies Partial<RunningAgent>), group: 'needsYou' });
const taskRow = (session: ListRow | null): WorkRow => ({ kind: 'task', key: startedTask.id, task: startedTask, session });

function drawList(rows: WorkRow[], onAnswerThere = vi.fn(), continuesThere: string | null = null, isReopened = false) {
  const monitor = monitorOf();
  const claimFocus = vi.fn(() => true);
  const list = (shown: WorkRow[], inFront: string | null = null) => (
    <IntlProvider locale="en" messages={en}>
      <WorkList
        ref={null}
        monitor={{ ...monitor, actions: { ...monitor.actions, claimFocus } }}
        list={{ rows: shown, elsewhere: [] }}
        chosen={null}
        isNewShown={false}
        inFront={inFront}
        continuesThere={continuesThere}
        state={{ endedAtMs: {}, refusal: null, stopping: new Set(), takenOffAtMs: {} }}
        spellOf={() => ({ doing: 'rests', sinceMs: null, isReopened })}
        repositoryOf={() => null}
        nameOf={(row) => row.key}
        hueOf={() => null}
        notice={null}
        onNew={vi.fn()}
        onChoose={vi.fn()}
        onContinue={vi.fn()}
        onPutBack={vi.fn()}
        onGone={vi.fn()}
        onAnswerThere={onAnswerThere}
        onElsewhere={vi.fn()}
      />
    </IntlProvider>
  );
  const { rerender } = render(list(rows));
  return { show: (next: WorkRow[], inFront: string | null = null) => rerender(list(next, inFront)), onAnswerThere };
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

it('asks nothing twice beside the terminal it is asked in, and asks in full again once that is left', () => {
  const row = taskRow(waiting(1, outside));
  const { show } = drawList([row]);
  show([row], startedTask.id);
  expect(screen.queryByText('Go on?')).toBeNull();
  expect(screen.queryByTestId('running-ask-answer-there')).toBeNull();
  show([row]);
  expect(screen.getByText('Go on?')).toBeVisible();
});

it('folds no card under a hand that is in the list', () => {
  const row = taskRow(waiting(1, outside));
  const { show } = drawList([row]);
  fireEvent.pointerDown(screen.getByTestId('running-ask-answer-there'));
  show([row], startedTask.id);
  expect(screen.getByTestId('running-ask-answer-there')).toBeVisible();
  fireEvent.pointerLeave(screen.getByTestId('work-rows'));
  expect(screen.queryByTestId('running-ask-answer-there')).toBeNull();
});

it('says only where to answer when the question is not known', () => {
  drawList([taskRow(waiting(1, { ...outside, question: null, waitsFor: 'answer' } as RunningAsk))]);
  expect(screen.queryByTestId('running-ask-question')).toBeNull();
  expect(screen.getByTestId('running-ask-answer-there')).toBeVisible();
});

it('marks what ended unseen and writes its name as strongly as a chosen one, unlike a resting one', () => {
  const at = (state: RunningAgent['state']) => taskRow({ ...sessionOf(1, { state }), group: 'idle' } as ListRow);
  const name = () => screen.getByText(startedTask.id).className;
  const { show } = drawList([at('finished')]);
  expect(screen.getByTestId('work-task-state').querySelector(':scope > .rounded-full'), 'a dot inside an inline part has no size').not.toBeNull();
  expect(name()).toContain('--color-text-primary');
  show([at('idle')]);
  expect(screen.getByTestId('work-task-state').querySelector('.rounded-full')).toBeNull();
  expect(name()).toContain('--color-text-secondary');
});

it('calls an agent that Continue opened and nobody has written to yet neither finished nor idle', () => {
  const at = (state: RunningAgent['state']) => taskRow({ ...sessionOf(1, { state }), group: 'idle' } as ListRow);
  const { show } = drawList([at('idle')], vi.fn(), null, true);
  const said = () => screen.getByTestId('work-task-state');
  expect(said()).toHaveTextContent(/^Opened again$/);
  show([at('finished')]);
  expect(said()).toHaveTextContent(/^Opened again$/);
  expect(screen.getByText(startedTask.id).className).toContain('--color-text-secondary');
  show([at('working')]);
  expect(said()).toHaveTextContent(/^Working/);
});

it.each([[null, 1], [startedTask.id, 0]])('offers Continue in the row only where the stage does not (%s)', (continuesThere, times) => {
  drawList([{ kind: 'task', key: startedTask.id, task: { ...startedTask, terminals: [], canContinue: true }, session: null }], vi.fn(), continuesThere);
  expect(screen.queryAllByTestId('work-row-continue')).toHaveLength(times);
});
