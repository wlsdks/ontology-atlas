import { createRef } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import type { RunningAgent, RunningAsk } from '@/shared/lib/work-status/signals/running-board';

import en from '../../../../../messages/en.json';
import type { TaskChangesRead } from '../../model/work/changes-reader';
import { changesIn, counted, folder } from '../../model/work/task-changes.fixture';
import { monitorOf, sessionOf } from '../../model/monitor.fixture';
import type { ListRow } from '../sessions/list-layout';
import { WorkList } from './WorkList';
import type { WorkRow } from './work-rows';

const outside: RunningAsk = { kind: 'outside', tool: 'claudeCode', waitsFor: 'approval', terminal: null, folder: '/sample/repo', question: 'Go on?', push: null, step: null, sinceMs: 0 };
const atlas: RunningAsk = { kind: 'atlas', waitKey: 's:1', question: { kind: 'command' }, line: null, command: 'ls', path: null, notCommitted: null, choices: ['allow_once', 'reject_once'], openThere: false, folder: null, sinceMs: 0 };
const waiting = (number: number, ask: RunningAsk): ListRow => ({ ...sessionOf(number, { group: 'needsYou', state: ask.kind === 'atlas' ? 'asks' : 'waitingApproval', ask } satisfies Partial<RunningAgent>), group: 'needsYou' });
const taskRow = (session: ListRow | null): WorkRow => ({ kind: 'task', key: startedTask.id, task: startedTask, session });

function drawList(rows: WorkRow[], continuesThere: string | null = null, changes: TaskChangesRead | null = null, isReopened = false) {
  const list = (shown: WorkRow[], elsewhere: ListRow[] = []) => (
    <IntlProvider locale="en" messages={en}>
      <WorkList
        ref={createRef()}
        monitor={monitorOf()}
        list={{ rows: shown, elsewhere }}
        chosen={null}
        isNewShown={false}
        continuesThere={continuesThere}
        state={{ endedAtMs: {}, refusal: null, stopping: new Set(), takenOffAtMs: {} }}
        spellOf={() => ({ doing: 'rests', sinceMs: null, isReopened })}
        repositoryOf={() => null}
        changesOf={() => changes}
        nameOf={(row) => row.key}
        notice={null}
        chooseRepository={null}
        onNew={vi.fn()}
        onChoose={vi.fn()}
        onContinue={vi.fn()}
        onPutBack={vi.fn()}
        onGone={vi.fn()}
        onElsewhere={vi.fn()}
      />
    </IntlProvider>
  );
  const { rerender } = render(list(rows));
  return { show: (next: WorkRow[], elsewhere?: ListRow[]) => rerender(list(next, elsewhere)) };
}

const rows = () => screen.getAllByTestId('work-row');
const asks = (command: string | null) => waiting(1, { ...outside, step: command === null ? null : { step: { line: { words: [], full: command, description: null, scriptLines: null, kind: null } } } } as unknown as RunningAsk);

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

it('writes the whole command a waiting agent asks about, and of a longer one only how long it is', () => {
  const push = 'git push -u origin fix/session-list-config-homes';
  const { show } = drawList([taskRow(asks(push))]);
  expect(screen.getByTestId('work-asked-command')).toHaveTextContent(new RegExp(`^${push}$`));
  const long = `curl ${'x'.repeat(200)}`;
  show([taskRow(asks(long))]);
  expect(screen.queryByTestId('work-asked-command')).toBeNull();
  expect(screen.getByTestId('work-asked')).toHaveTextContent('205');
  expect(screen.getByTestId('work-asked')).not.toHaveTextContent('curl');
});

it('asks the question itself where no command is known, or where the last command is not what it asks about', () => {
  const { show } = drawList([taskRow(asks(null))]);
  expect(screen.getByTestId('work-asked')).toHaveTextContent('Go on?');
  const asked = asks('ls');
  show([taskRow(waiting(1, { ...asked.agent.ask, waitsFor: 'answer' } as RunningAsk))]);
  expect(screen.getByTestId('work-asked')).toHaveTextContent('Go on?');
});

it('says a new state at once under the hand, while no row moves or changes its height', () => {
  vi.spyOn(HTMLElement.prototype, 'offsetHeight', 'get').mockReturnValue(48);
  const works = (key: string): WorkRow => ({ kind: 'task', key, task: { ...startedTask, id: key }, session: null });
  const asking = { ...works('b'), session: asks('ls') };
  const { show } = drawList([works('a'), works('b')]);
  fireEvent.pointerDown(rows()[1]!);
  show([asking, works('a')]);
  expect(rows().map((row) => row.dataset.glide)).toEqual(['a', 'b']);
  expect(rows()[1]).toHaveAttribute('data-waits', 'true');
  expect(rows()[1]!.style.height).toBe('48px');
  expect(screen.queryByTestId('work-asked-command'), 'it grows only once the hand is gone').toBeNull();
  fireEvent.pointerLeave(screen.getByTestId('work-rows'));
  expect(rows().map((row) => row.dataset.glide)).toEqual(['b', 'a']);
  expect(rows()[0]!.style.height).toBe('');
  expect(screen.getByTestId('work-asked-command')).toHaveTextContent('ls');
});

it('keeps an answered session in its place under the hand, saying what it does now', () => {
  const session = waiting(2, atlas);
  const { show } = drawList([{ kind: 'session', key: session.key, session }, taskRow(null)]);
  fireEvent.pointerDown(rows()[0]!);
  show([taskRow(null)], [{ ...session, ...sessionOf(2, { state: 'working' }) } as ListRow]);
  expect(rows()[0]!.dataset.glide).toBe(session.key);
  expect(rows()[0]).not.toHaveAttribute('data-waits');
  fireEvent.pointerLeave(screen.getByTestId('work-rows'));
  expect(rows()).toHaveLength(1);
});

it('writes the name of what ended unseen as strongly as a chosen one, unlike a resting one', () => {
  const at = (state: RunningAgent['state']) => taskRow({ ...sessionOf(1, { state }), group: 'idle' } as ListRow);
  const name = () => screen.getByText(startedTask.id).className;
  const { show } = drawList([at('finished')]);
  expect(name()).toContain('--color-text-primary');
  show([at('idle')]);
  expect(name()).toContain('--color-text-secondary');
});

it('calls an agent that Continue opened and nobody has written to yet neither finished nor idle', () => {
  const at = (state: RunningAgent['state']) => taskRow({ ...sessionOf(1, { state }), group: 'idle' } as ListRow);
  const { show } = drawList([at('idle')], null, null, true);
  const said = () => screen.getByTestId('work-task-state');
  expect(said()).toHaveTextContent(/^Opened again$/);
  show([at('finished')]);
  expect(said()).toHaveTextContent(/^Opened again$/);
  expect(rows()[0]!.querySelector('[data-glyph="done"]')).toBeNull();
  expect(screen.getByText(startedTask.id).className).toContain('--color-text-secondary');
  show([at('working')]);
  expect(said()).toHaveTextContent(/^Working/);
});

it.each([[null, 1], [startedTask.id, 0]])('offers Continue in the row only where the stage does not (%s)', (continuesThere, times) => {
  drawList([{ kind: 'task', key: startedTask.id, task: { ...startedTask, terminals: [], canContinue: true }, session: null }], continuesThere);
  expect(screen.queryAllByTestId('work-row-continue')).toHaveLength(times);
});

it('writes the changed lines of a task once its agent has finished, and not while it works', () => {
  const changes = changesIn([{ of: folder('src'), files: [counted('src/a.ts', 214, 8)] }]);
  const at = (state: RunningAgent['state']) => taskRow({ ...sessionOf(1, { state }), group: 'idle' } as ListRow);
  const { show } = drawList([at('finished')], null, changes);
  expect(screen.getByTestId('work-lines')).toHaveTextContent('+214−8');
  show([at('working')]);
  expect(screen.queryByTestId('work-lines')).toBeNull();
});
