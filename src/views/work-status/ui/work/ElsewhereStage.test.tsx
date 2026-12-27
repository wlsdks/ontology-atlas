import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { RunningAsk } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeActivity } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../messages/en.json';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '../../model/monitor.fixture';
import { ANSWER_GUARD_MS } from '../ask/use-answer-guard';
import type { ListRow } from '../sessions/list-layout';
import { ElsewhereStage } from './ElsewhereStage';

const ask: RunningAsk = { kind: 'atlas', waitKey: 's:1', question: { kind: 'command' }, line: { words: ['ls'], full: 'ls', description: null, scriptLines: null, kind: null }, command: 'ls', path: null, notCommitted: null, choices: ['allow_once', 'reject_once'], openThere: true, folder: null, sinceMs: 0 };
const asking = { ...sessionOf(1, { group: 'needsYou', state: 'asks', ask }), group: 'needsYou' } as ListRow;
const goesOn = { ...sessionOf(1, { state: 'working', ask: null }), group: 'working' } as ListRow;

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it('says what came of an answer after its request has left, until the next one asks', () => {
  vi.useFakeTimers({ toFake: ['performance'] });
  const drawn = (session: ListRow) => <IntlProvider locale="en" messages={en}><ElsewhereStage monitor={monitorOf()} session={session} /></IntlProvider>;
  const { rerender } = render(drawn(asking));
  vi.advanceTimersByTime(ANSWER_GUARD_MS + 1);
  const allow = screen.getByTestId('running-ask-allow');
  fireEvent.pointerDown(allow);
  fireEvent.click(allow);
  rerender(drawn(goesOn));
  expect(screen.getByTestId('work-answered')).toHaveTextContent(en.agentTalk.permission.answered.allow);
  rerender(drawn(asking));
  expect(screen.queryByTestId('work-answered')).toBeNull();
});

it('lists ten files not committed and the rest at a press, each by its own name, and marks one at a time', () => {
  // jsdom scrolls nothing.
  Element.prototype.scrollIntoView = vi.fn();
  const deep = `src/${'nested/'.repeat(20)}rows.ts`;
  // Newest first, so the long path is the first.
  const paths = [deep, ...Array.from({ length: 11 }, (_, index) => `src/part-${index + 1}.ts`)];
  const activity = { uncommitted: 12, files: paths.map((path, index) => ({ path, changedAt: FIXTURE_NOW_MS / 1000 - index })), commits: [], onBase: true } as unknown as WorktreeActivity;
  render(<IntlProvider locale="en" messages={en}><ElsewhereStage monitor={monitorOf({ activity: new Map([[goesOn.agent.worktreeId!, activity]]) })} session={goesOn} /></IntlProvider>);
  const files = () => screen.getAllByTestId('monitor-opened-file').map((item) => within(item).getByRole('button'));
  expect(files()).toHaveLength(10);
  expect(files()[0]).toHaveTextContent('src/…/rows.ts');
  expect(files()[0]).toHaveAttribute('title', deep);
  fireEvent.click(screen.getByTestId('monitor-more-files'));
  expect(files()).toHaveLength(12);
  expect(screen.queryByTestId('monitor-more-files')).toBeNull();

  const marked = () => files().filter((file) => file.getAttribute('aria-pressed') === 'true').map((file) => file.title);
  expect(marked()).toEqual([]);
  fireEvent.click(files()[1]!);
  expect(marked()).toEqual([paths[1]]);
  fireEvent.click(files()[11]!);
  expect(marked()).toEqual([paths[11]]);
  fireEvent.click(files()[11]!);
  expect(marked()).toEqual([]);
});
