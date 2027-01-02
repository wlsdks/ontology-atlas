import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { createRef } from 'react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import type { AgentChangesInput, AgentChangesTakeBackInput, TakenBackAtOnce } from '@/shared/contract/agent-changes';
import { startedTask } from '@/shared/lib/started-work/started-work.fixture';
import { changesOf, fileOf, linesOf, NONE_LEFT_OUT, requestOf, SHOP } from '@/tests/helpers/agent-changes';
import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../../../messages/en.json';
import { changesIn, counted, folder } from '../../../model/work/task-changes.fixture';
import { ResultPane } from './ResultPane';
import { usePanelOrder } from './use-panel-order';

const invoke = vi.hoisted(() => ({ now: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), Channel: class { onmessage = () => {}; }, invoke: (command: string, input?: unknown) => invoke.now(command, input) }));
vi.mock('@/shared/lib/desktop-shell/native-invoke', () => ({ nativeInvoke: () => invoke.now }));

const WORKTREE = '/work/shop-tax';
const PRICE = 'src/price.ts';
const undone: TakenBackAtOnce = { id: 'back-1', at: null, folder: WORKTREE, files: [PRICE], requests: ['first'], bringsBack: false, isTakenBack: false };

let repository = '';
let count = 0;
/** The agent changed a second file, which no undo takes back. */
let staysToo = false;
const asked: { changesIn: string[]; takeBack: AgentChangesTakeBackInput[] } = { changesIn: [], takeBack: [] };

beforeEach(() => {
  // What was read of one repository outlives the screen.
  repository = `${SHOP}-${(count += 1)}`;
  asked.changesIn = [];
  asked.takeBack = [];
  let isUndone = false;
  staysToo = false;
  invoke.now = invokeOf({
    agent_changes: ({ repositoryPath }: AgentChangesInput) => {
      asked.changesIn.push(repositoryPath);
      return changesOf([requestOf('other', { task: 'task-2', folder: '/work/shop-fix' }), requestOf('first', { files: [fileOf(PRICE, { isTakenBack: isUndone }), ...(staysToo ? [fileOf('src/tax.ts')] : [])] })], isUndone ? [undone] : []);
    },
    agent_changes_take_back: {
      offer: (input: AgentChangesTakeBackInput) => {
        asked.takeBack.push(input);
        return { shown: { folders: [{ folder: WORKTREE, isHere: false, files: [{ path: PRICE, becomes: { kind: 'taken-back', shows: linesOf('const tax = 0.1;', 'const tax = 0;') } }] }] } };
      },
      press: () => {
        isUndone = !isUndone;
        return [{ kind: 'done', did: { folder: WORKTREE, files: 1, moved: [], stagedApart: [], id: 'back-1' } }];
      },
    },
  });
});
afterEach(cleanup);

const read = changesIn([{ of: folder('src'), files: [counted(PRICE, 1, 1), counted('src/tax.ts', 4, 0)] }]);
function Pane({ isAtWork = false, listed = read, mergedInto = null }: { isAtWork?: boolean; listed?: typeof read; mergedInto?: string | null }) {
  return (
    <ResultPane ref={createRef()} mergedInto={mergedInto} task={{ ...startedTask, id: 'task-1', folder: WORKTREE, repository, startedAt: 0 }} subagents={null} isAtWork={isAtWork} left={null} came={null} read={listed} arranged={usePanelOrder('task-1', listed)} file={{ openPath: null, lastPath: null, press: () => undefined, pressNote: () => undefined, removeNote: () => undefined, close: () => undefined }} isSeeNext={false} notes={[]} taskName={() => null} titleOf={(note) => note} nowMs={0} />
  );
}
const pane = (of: Parameters<typeof Pane>[0] = {}) => <IntlProvider locale="en" timeZone="UTC" messages={en} onError={(error) => { throw error; }}><Pane {...of} /></IntlProvider>;
const press = (testId: string) => act(async () => void fireEvent.click(screen.getByTestId(testId)));

it('undoes what the agent of this task changed after a question that names it, and brings it back from the same place', async () => {
  const { rerender } = render(pane());
  expect(await screen.findByTestId('work-undo-changes')).toHaveTextContent('price.ts');
  await press('work-undo-changes');
  const question = await screen.findByTestId('git-take-back-question');
  expect(asked.takeBack).toEqual([expect.objectContaining({ repositoryPath: repository, picked: ['first'], place: 'where-it-worked' })]);
  expect(question).toHaveTextContent('The other changed file of this task stays as it is');
  expect(question, 'the folder of the task goes without saying').not.toHaveTextContent(WORKTREE);
  expect(screen.queryByRole('checkbox')).toBeNull();
  await press('git-take-back-go');
  expect(await screen.findByTestId('work-undone')).toHaveTextContent('Undid 1 file');
  expect(screen.queryByTestId('work-undo-changes')).toBeNull();

  rerender(pane({ listed: changesIn([]) }));
  expect(screen.queryByTestId('work-changes-said'), 'the undone row says why no file is listed').toBeNull();
  await press('work-bring-back');
  expect(asked.takeBack.at(-1)!.picked).toEqual(['back-1']);
  expect(await screen.findByTestId('git-take-back-question')).toHaveTextContent('Bring 1 file back?');
  await press('git-take-back-go');
  rerender(pane());
  expect(await screen.findByTestId('work-undo-changes')).toBeVisible();
});

it.each([[false], [true]])('still offers the way back after the task was left, also beside a file that stayed (%s)', async (isBeside) => {
  staysToo = isBeside;
  const first = render(pane());
  await screen.findByTestId('work-undo-changes');
  await press('work-undo-changes');
  await screen.findByTestId('git-take-back-question');
  await press('git-take-back-go');
  await screen.findByTestId('work-undone');
  first.unmount();
  render(pane());
  expect(await screen.findByTestId('work-bring-back')).toBeVisible();
  expect(screen.queryAllByTestId('work-undo-changes')).toHaveLength(isBeside ? 1 : 0);
});

it('offers no undo while the agent works, and reads anew once it rests', async () => {
  const { rerender } = render(pane());
  await screen.findByTestId('work-undo-changes');
  rerender(pane({ isAtWork: true }));
  expect(screen.queryByTestId('work-undo')).toBeNull();
  const before = asked.changesIn.length;
  rerender(pane());
  await waitFor(() => expect(asked.changesIn.length).toBeGreaterThan(before));
  expect(new Set(asked.changesIn)).toEqual(new Set([repository]));
});

it('says before an undo of merged work that the base branch keeps it', async () => {
  render(pane({ mergedInto: 'main' }));
  await screen.findByTestId('work-undo-changes');
  await press('work-undo-changes');
  expect(await screen.findByTestId('git-take-back-question')).toHaveTextContent('Undoing here changes only this worktree, and main stays as it is.');
});

it('says why it offers no undo of a file that another task left the same text in', async () => {
  const notToldApart = { ...NONE_LEFT_OUT, alsoWritten: [{ path: PRICE, by: ['other'] }] };
  invoke.now = invokeOf({ agent_changes: () => changesOf([requestOf('first', { files: [], notToldApart }), requestOf('other', { task: 'task-2', folder: '/work/shop-fix' })]) });
  render(pane());
  expect(await screen.findByTestId('work-undo-stays')).toHaveTextContent(/^1 file stays, as Claude Code left the same text in it.*: src\/price\.ts\./);
  expect(screen.queryByTestId('work-undo-changes')).toBeNull();
});

it('names what the person may have saved while a command ran, as long as it still is changed', async () => {
  const notToldApart = { ...NONE_LEFT_OUT, unsure: ['src/tax.ts', 'src/gone.ts'] };
  invoke.now = invokeOf({ agent_changes: () => changesOf([requestOf('first', { files: [fileOf(PRICE)], notToldApart })]) });
  render(pane());
  expect(await screen.findByTestId('work-undo-stays')).toHaveTextContent(/: src\/tax\.ts$/);
  expect(screen.getByTestId('work-undo-changes')).toBeInTheDocument();
});
