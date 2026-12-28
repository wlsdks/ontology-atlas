import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { FileAnswer } from '@/shared/lib/open-vault/evidence-protocol';
import type { RunningAgent, RunningAsk } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../../messages/en.json';
import type { Monitor } from '../../../model/monitor-view';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '../../../model/monitor.fixture';
import { ANSWER_GUARD_MS } from '../../ask/use-answer-guard';
import type { ListRow } from '../../sessions/list-layout';
import { ElsewhereChanged } from './ElsewhereChanged';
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
  const drawn = (session: ListRow) => <IntlProvider locale="en" messages={en}><ElsewhereStage monitor={monitorOf()} session={session} changed={null} onSeeCommits={vi.fn()} /></IntlProvider>;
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

/** As Rust answers with two code folders: a path is one file only when its folder is said. */
vi.mock('@/features/vault-ontology', async (original) => ({
  ...(await original<object>()),
  useFileConcepts: (paths: readonly string[], from: string | null) => new Map<string, FileAnswer>(paths.map((path) => [path, from === WORKTREE
    ? { kind: 'touches', marks: [{ concept: 'capability:pay', note: 'capabilities/pay', reason: { kind: 'path' } }] }
    : { kind: 'not-looked-at', why: 'several-folders' }])),
}));
vi.mock('@/entities/vault-session', async (original) => ({ ...(await original<object>()), useOpenFolderManifest: () => ({ docs: [{ slug: 'capabilities/pay', title: 'Pay' }] }) }));

const WORKTREE = '/sample/repo/.claude/worktrees/feat-sample-1';
const activityOf = (paths: readonly string[], patch: Partial<WorktreeActivity> = {}) =>
  ({ uncommitted: paths.length, files: paths.map((path, index) => ({ path, changedAt: FIXTURE_NOW_MS / 1000 - index })), commits: [], onBase: true, ...patch }) as unknown as WorktreeActivity;
const changed = (activity: WorktreeActivity | null, session = goesOn, more: Partial<Monitor> = {}) => (
  <IntlProvider locale="en" messages={en}>
    <ElsewhereChanged monitor={monitorOf({ activity: new Map(activity ? [[goesOn.agent.worktreeId!, activity]] : []), ...more })} session={session} form="beside" commitsAsked={0} />
  </IntlProvider>
);

it('lists twelve files not committed and the rest at a press, the newest first and each by its whole path', () => {
  const deep = `src/${'nested/'.repeat(20)}rows.ts`;
  const paths = [deep, ...Array.from({ length: 13 }, (_, index) => `src/part-${index + 1}.ts`)];
  render(changed(activityOf(paths)));
  const files = () => screen.getAllByTestId('monitor-opened-file').map(({ dataset }) => dataset.file);
  expect(files()).toEqual(paths.slice(0, 12));
  expect(screen.getByTitle(deep)).toHaveTextContent(deep);
  expect(screen.getByTestId('monitor-more-files')).toHaveTextContent('2 more');
  fireEvent.click(screen.getByTestId('monitor-more-files'));
  expect(files()).toEqual(paths);
  expect(screen.queryByTestId('monitor-more-files')).toBeNull();
});

it('tells a folder still being read, one Git did not answer for, and one with nothing changed apart', () => {
  const { rerender } = render(changed(null));
  const panel = () => screen.getByTestId('work-elsewhere-changed').textContent;
  expect(panel()).toBe(en.workStatus.computer.verdict.first);
  rerender(changed(activityOf([], { uncommitted: null })));
  expect(panel()).toBe(en.workStatus.computer.verdict.unread);
  rerender(changed(activityOf([], { onBase: false, commits: [{ hash: '0a1b2c3d4e', subject: 'fix: pay' }] as WorktreeActivity['commits'] })));
  expect(panel()).toContain(en.workStatus.startWork.pane.none);
  expect(screen.getByTestId('monitor-commits')).toHaveTextContent('0a1b2c3fix: pay');
});

it('names the concepts that cite the uncommitted files of the session, read from its own worktree', () => {
  // The agent may run in a folder inside its worktree, and Git names the files from the top.
  const session = { ...goesOn, agent: { ...goesOn.agent, folder: `${WORKTREE}/packages/web` } };
  render(changed(activityOf(['src/pay.ts']), session, { map: 'same', worktrees: [{ id: goesOn.agent.worktreeId, path: WORKTREE } as WorktreeRow] }));
  expect(screen.getByTestId('monitor-opened-concepts')).toHaveTextContent('Pay1 file not committed');
});

it('writes the newest step once, over the ones before it', () => {
  const step = (name: string, agoMs: number) => ({ tool: 'Bash', line: { words: [name], full: name, description: null, scriptLines: null, kind: null }, startedAtMs: FIXTURE_NOW_MS - agoMs, endedAtMs: FIXTURE_NOW_MS - agoMs + 10, failed: false });
  const session = { ...goesOn, agent: { ...goesOn.agent, recent: [step('first', 3000), step('second', 2000), step('third', 1000)] as unknown as RunningAgent['recent'] } };
  render(<IntlProvider locale="en" messages={en}><ElsewhereStage monitor={monitorOf()} session={session} changed={null} onSeeCommits={vi.fn()} /></IntlProvider>);
  expect(screen.getByTestId('work-doing-now')).toHaveTextContent('third');
  expect(screen.getAllByTestId('monitor-opened-step').map((row) => row.textContent!.replace(/^[\d:]+/, ''))).toEqual(['second', 'first']);
});
