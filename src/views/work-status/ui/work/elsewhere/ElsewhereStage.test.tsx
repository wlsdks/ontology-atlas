import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { FileAnswer } from '@/shared/lib/open-vault/evidence-protocol';
import type { RunningAgent, RunningAsk } from '@/shared/lib/work-status/signals/running-board';
import type { WorktreeActivity, WorktreeRow } from '@/shared/lib/work-status/tauri-work-status';

import en from '../../../../../../messages/en.json';
import type { ListRow, Monitor } from '@/widgets/work-monitor';
import { FIXTURE_NOW_MS, monitorOf, sessionOf } from '@/widgets/work-monitor/model/monitor.fixture';
import { ANSWER_GUARD_MS } from '@/widgets/work-monitor/ui/ask/use-answer-guard';
import { leftBy } from '../../../model/work/left-to-do';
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
  const drawn = (session: ListRow) => <IntlProvider locale="en" messages={en}><ElsewhereStage monitor={monitorOf()} session={session} changed={null} hasPanel={false} onSeeCommits={vi.fn()} onWentOn={vi.fn()} /></IntlProvider>;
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
  ({ uncommitted: paths.length, files: paths.map((path, index) => ({ path, changedAt: FIXTURE_NOW_MS / 1000 - index })), removedFiles: [], commits: [], onBase: true, ...patch }) as unknown as WorktreeActivity;
const own = { id: goesOn.agent.worktreeId, path: WORKTREE, branch: 'feat/sample-1', missing: false, standing: 'ahead', ahead: 1, lastCommitAt: null } as WorktreeRow;
const changed = (activity: WorktreeActivity, session = goesOn, { commitsAsked = 0, isAtRest = true, ...more }: Partial<Monitor> & { commitsAsked?: number; isAtRest?: boolean } = {}) => {
  const monitor = monitorOf({ activity: new Map([[own.id, activity]]), worktrees: [own], ...more });
  return (
    <IntlProvider locale="en" messages={en}>
      <ElsewhereChanged monitor={monitor} session={session} trees={leftBy(session, monitor)} isAtRest={() => isAtRest} form="beside" commitsAsked={commitsAsked} />
    </IntlProvider>
  );
};

it('lists changed files under their folders, the largest first, twelve of an opened one and the rest at a press', () => {
  const deep = `src/${'nested/'.repeat(20)}rows.ts`;
  const paths = [deep, ...Array.from({ length: 13 }, (_, index) => `src/part-${index + 1}.ts`)];
  render(changed(activityOf(['docs/a.md', ...paths, 'README.md'])));
  const folders = screen.getAllByTestId('work-left-folder');
  expect(folders.map(({ textContent }) => textContent)).toEqual(['src14', 'Top folder1', 'docs1']);
  expect(screen.queryByTestId('monitor-opened-file')).toBeNull();
  fireEvent.click(folders[0]!);
  const files = () => screen.getAllByTestId('monitor-opened-file').map(({ dataset }) => dataset.file);
  expect(files()).toEqual(paths.slice(0, 12));
  expect(screen.getByTitle(deep.slice('src/'.length))).toBeInTheDocument();
  expect(screen.getByTestId('monitor-more-files')).toHaveTextContent('2 more');
  fireEvent.click(screen.getByTestId('monitor-more-files'));
  expect(files()).toEqual(paths);
  expect(screen.queryByTestId('monitor-more-files')).toBeNull();
});

it('lists a few files with no folder to press, and says how many it did not read by name', () => {
  render(changed(activityOf(['src/a.ts', 'docs/b.md'], { uncommitted: 9 })));
  expect(screen.getAllByTestId('monitor-opened-file')).toHaveLength(2);
  expect(screen.queryByTestId('work-left-folder')).toBeNull();
  expect(screen.getByTestId('work-left-unnamed')).toHaveTextContent('and 7 more');
});

const COMMITTED = { onBase: false, unpushed: 1, commits: [{ hash: '0a1b2c3d4e', subject: 'fix: pay' }] as WorktreeActivity['commits'], committedCount: 0, committedFiles: [] };

it('lists the commits only once its request asked for them', () => {
  // As a browser answers.
  const scroll = vi.fn(() => Promise.resolve());
  Object.defineProperty(Element.prototype, 'scrollIntoView', { configurable: true, value: scroll });
  const { rerender } = render(changed(activityOf([], COMMITTED)));
  expect(screen.queryByTestId('monitor-commits')).toBeNull();
  rerender(changed(activityOf([], COMMITTED), goesOn, { commitsAsked: 1 }));
  expect(screen.getByTestId('monitor-commits')).toHaveTextContent('0a1b2c3fix: pay');
  expect(scroll).toHaveBeenCalledTimes(1);
  rerender(changed(activityOf([], COMMITTED), goesOn, { commitsAsked: 2 }));
  expect(scroll).toHaveBeenCalledTimes(2);
  Reflect.deleteProperty(Element.prototype, 'scrollIntoView');
});

it('says at rest what is left to do with the words for the agent, which one press copies', async () => {
  const writeText = vi.fn().mockResolvedValue(undefined);
  vi.stubGlobal('navigator', Object.assign(Object.create(navigator), { clipboard: { writeText } }));
  render(changed(activityOf([], COMMITTED)));
  const card = screen.getByTestId('work-left');
  expect(card.querySelector('h3')).toHaveTextContent('Ask the agent to push');
  expect(card).toHaveTextContent('1 commit is only on this computer');
  expect(screen.getByTestId('work-left-words')).toHaveTextContent('Push branch feat/sample-1');
  fireEvent.click(screen.getByTestId('work-left-copy'));
  expect(writeText).toHaveBeenCalledWith('Push branch feat/sample-1');
  expect(await screen.findByRole('button', { name: 'Copied' })).toBeInTheDocument();
  vi.unstubAllGlobals();
});

it('says while the agent works only where its work is', () => {
  render(changed(activityOf([], COMMITTED), goesOn, { isAtRest: false }));
  expect(screen.getByTestId('work-left').querySelector('h3')).toHaveTextContent('1 commit is only on this computer');
  expect(screen.getByTestId('work-left')).toHaveTextContent('feat/sample-1');
  expect(screen.queryByTestId('work-left-words')).toBeNull();
});

it('names the concepts that cite the uncommitted files of the session, read from its own worktree', () => {
  // The agent may run in a folder inside its worktree, and Git names the files from the top.
  const session = { ...goesOn, agent: { ...goesOn.agent, folder: `${WORKTREE}/packages/web` } };
  render(changed(activityOf(['src/pay.ts']), session, { map: 'same' }));
  fireEvent.click(screen.getByTestId('work-left-concepts'));
  expect(screen.getByTestId('monitor-opened-concepts')).toHaveTextContent('Pay1 file');
});

const step = (name: string, agoMs: number) => ({ tool: 'Bash', line: { words: [name], full: name, description: null, scriptLines: null, kind: null }, startedAtMs: FIXTURE_NOW_MS - agoMs, endedAtMs: FIXTURE_NOW_MS - agoMs + 10, failed: false });
const recent = [step('first', 3000), step('second', 2000), step('third', 1000)] as unknown as RunningAgent['recent'];
const staged = (agent: Partial<RunningAgent>, activity?: WorktreeActivity, group = goesOn.group, worktrees: WorktreeRow[] = []) => (
  <IntlProvider locale="en" messages={en}>
    <ElsewhereStage monitor={monitorOf({ worktrees, activity: new Map(activity ? [[goesOn.agent.worktreeId!, activity]] : []) })} session={{ ...goesOn, group, agent: { ...goesOn.agent, recent, ...agent } }} changed={null} hasPanel={(activity?.uncommitted ?? 0) > 0} onSeeCommits={vi.fn()} onWentOn={vi.fn()} />
  </IntlProvider>
);
const listed = () => screen.getAllByTestId('monitor-opened-step').map((row) => row.textContent!.replace(/^[\d:]+/, ''));

it('writes the newest step once, over the ones before it', () => {
  render(staged({}));
  expect(screen.getByTestId('work-doing-now')).toHaveTextContent('third');
  expect(listed()).toEqual(['second', 'first']);
});

it.each([
  ['finished', { kind: 'finished', atMs: FIXTURE_NOW_MS }],
  ['waiting for its subagents', { kind: 'waitsForSubagents' }],
  ['at programs of its own', { kind: 'programs', programs: [] }],
])('keeps the last step in the list where nothing writes it above: %s', (_, line) => {
  render(staged({ line: line as unknown as RunningAgent['line'] }));
  expect(screen.queryByTestId('work-doing-now')).toBeNull();
  expect(listed()).toEqual(['third', 'second', 'first']);
});

it('says in a line that nothing changed or that Git did not answer, and nothing while it is read', () => {
  const { none } = en.workStatus.startWork.pane;
  const { unread } = en.workStatus.computer.verdict;
  const { rerender } = render(staged({}));
  expect(screen.queryByText(none)).toBeNull();
  for (const [patch, says] of [
    [{ unpushed: 0 }, none],
    [{ onBase: false }, none],
    [{ uncommitted: null }, unread],
    [{ onBase: false, commits: null }, unread],
    // Committed to the base branch, and squashed into it.
    [{ unpushed: 1 }, null],
    [{ onBase: false, commits: [{ hash: '0a1b2c3', subject: 'fix', at: null }], inBase: true }, null],
  ] as const) {
    rerender(staged({}, activityOf([], patch as Partial<WorktreeActivity>)));
    expect([none, unread].filter((line) => screen.queryByText(line))).toEqual(says === null ? [] : [says]);
  }
  // Committed to the base branch and pushed, before and since the session began.
  for (const [agoS, says] of [[3600, 1], [60, 0]] as const) {
    rerender(staged({ startedAtMs: FIXTURE_NOW_MS - 600_000 }, activityOf([], { unpushed: 0 }), goesOn.group, [{ ...own, lastCommitAt: FIXTURE_NOW_MS / 1000 - agoS }]));
    expect(screen.queryAllByText(none)).toHaveLength(says);
  }
  rerender(staged({}, activityOf(['a.ts'])));
  expect(screen.queryByText(none)).toBeNull();
});

const says = () => screen.getByTestId('work-elsewhere-says').textContent;
const minutesAgo = (minutes: number) => FIXTURE_NOW_MS - minutes * 60_000;
const subagent = (number: number, task: string | null, more: object = {}) => ({ number, type: 'implementer', task, state: 'working', activity: 'active', step: null, sinceMs: null, startedAtMs: minutesAgo(10), lifted: false, ...more });

it('names each subagent by its task, and by its kind only where no task was read', () => {
  const allSubagents = [subagent(1, 'Build the tabs'), subagent(2, 'Review the tabs'), subagent(3, null)] as unknown as RunningAgent['allSubagents'];
  render(staged({ allSubagents, line: { kind: 'waitsForSubagents', count: 3, sinceMs: FIXTURE_NOW_MS } }));
  expect(says()).toBe('3 subagents share the work.');
  expect(screen.getAllByTestId('monitor-subagent').map((row) => row.textContent)).toEqual(['Build the tabsimplementer10 min', 'Review the tabsimplementer10 min', 'implementer10 min']);
});

it('puts the words the agent gave a step before its command, and makes none up', () => {
  const described = { ...step('pnpm', 2000), line: { ...step('pnpm', 2000).line, description: 'Run the checks' } };
  render(staged({ recent: [described, step('ls', 1000)] as unknown as RunningAgent['recent'] }));
  expect(listed()).toEqual(['Run the checks']);
  expect(screen.getByTestId('work-doing-now')).toHaveTextContent(/^Did just now.*ls$/);
});

it.each([
  ['answered', { state: 'finished', line: { kind: 'finished', endedAtMs: minutesAgo(8) } }, 'Answered 8 min ago.', 'Check Ghostty in case it asked something.'],
  ['looked at', { state: 'idle', line: { kind: 'finished', endedAtMs: minutesAgo(8) } }, 'Answered 8 min ago.', 'Check Ghostty in case it asked something.'],
  ['quiet', { state: 'quiet', lastSignAtMs: minutesAgo(12) }, 'No activity for 12 min.', 'Check Ghostty.'],
  ['unlisted', { isListed: false }, 'Running.', 'Atlas could not read what it is doing.'],
])('answers first what it does and whether it needs the person: %s', (_, agent, sentence, more) => {
  render(staged({ terminal: 'ghostty', ...agent } as unknown as Partial<RunningAgent>));
  expect(says()).toBe(sentence);
  expect(screen.getByText(more)).toBeVisible();
  expect(screen.getByTestId('work-elsewhere-guide')).toHaveTextContent('This session’s terminal is in Ghostty.');
});

it.each([
  ['works', {}, null],
  ['answered', { state: 'finished', line: { kind: 'finished', endedAtMs: minutesAgo(8) } }, 'Stopped'],
  ['quiet', { state: 'quiet', lastSignAtMs: minutesAgo(12) }, 'May have stopped'],
  ['failed', { state: 'failed', lastSignAtMs: minutesAgo(2) }, 'Failed'],
  ['ended', { line: { kind: 'ended', endedAtMs: minutesAgo(1) } }, 'Ended'],
])('is lit only while its agent works, and says that it stopped: %s', (_, agent, mark) => {
  render(staged(agent as unknown as Partial<RunningAgent>));
  expect(screen.queryByTestId('work-elsewhere-light') === null).toBe(mark !== null);
  expect(screen.queryByTestId('work-elsewhere-stop')?.textContent ?? null).toBe(mark);
});

it('draws each lane from when its work began, the longest over the whole row', () => {
  const allSubagents = [subagent(1, 'Long', { startedAtMs: minutesAgo(40) }), subagent(2, 'Short'), subagent(3, 'Waits', { state: 'waiting' })] as unknown as RunningAgent['allSubagents'];
  render(staged({ allSubagents, line: { kind: 'waitsForSubagents', count: 3, sinceMs: FIXTURE_NOW_MS } }));
  expect(screen.getAllByTestId('monitor-subagent-lane').map(({ style }) => style.width)).toEqual(['100%', '25%']);
});

it('names the command it asks about once, and not again among its steps', () => {
  const waiting = step('git', 1000);
  const ask = { kind: 'outside', tool: 'claudeCode', waitsFor: 'approval', terminal: 'ghostty', folder: '/repo', question: null, push: null, step: { step: waiting, kind: null, running: true }, sinceMs: minutesAgo(3) };
  render(staged({ state: 'waitingApproval', ask, recent: [step('ls', 2000), waiting] } as unknown as Partial<RunningAgent>, undefined, 'needsYou'));
  expect(says()).toBe('Waiting for your answer.');
  expect(listed()).toEqual(['ls']);
});
