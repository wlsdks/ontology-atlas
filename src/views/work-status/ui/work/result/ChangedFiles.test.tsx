import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, expect, it, vi } from 'vitest';

import type { NotRead } from '@/shared/contract/work-changes';

import en from '../../../../../../messages/en.json';
import type { ReadChanges } from '../../../model/work/changed-parts';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { changesIn, concept, counted, folder, manyFiles } from '../../../model/work/task-changes.fixture';
import { useResultMarks } from '../head/ResultMarks';
import { ChangedFiles, type FilePresses } from './ChangedFiles';
import { usePanelOrder } from './use-panel-order';

const taskName = (task: string) => (task === 'gone' ? null : `Task ${task}`);
const NOW = Date.parse('2026-12-25T00:00:30.000Z');
const NO_FILE = { openPath: null, lastPath: null, press: () => undefined, pressNote: () => undefined, removeNote: () => undefined, close: () => undefined };
function Panel({ read, nowMs, file }: { read: TaskChangesRead | null; nowMs: number; file: FilePresses }) {
  return <ChangedFiles read={read} arranged={usePanelOrder('task', read)} file={file} isSeeNext={false} notes={[]} undo={null} isUndone={false} taskName={taskName} titleOf={(note) => (note === 'capabilities/cart' ? 'Cart total' : note)} nowMs={nowMs} />;
}
const drawn = (read: TaskChangesRead | null, nowMs = NOW, file: FilePresses = NO_FILE) => (
  <IntlProvider locale="en" messages={en} timeZone="UTC">
    <Panel read={read} nowMs={nowMs} file={file} />
  </IntlProvider>
);

/** The figures at the end of a row, as numbers. */
function figuresOf(row: Element) {
  const text = row.textContent ?? '';
  const of = (sign: string) => Number((text.match(new RegExp(`\\${sign}([\\d,]+)`))?.[1] ?? '0').replaceAll(',', ''));
  return { added: of('+'), removed: of('−') };
}
const add = (rows: Element[]) => rows.map(figuresOf).reduce((all, each) => ({ added: all.added + each.added, removed: all.removed + each.removed }), { added: 0, removed: 0 });
const total = ({ total: { added, removed } }: ReadChanges) => ({ added, removed });

afterEach(cleanup);

it.each([[1, 1], [16, 5]])('writes every one of %i files, whose lines add up to the total', (count, places) => {
  const read = manyFiles(count, places);
  render(drawn(read));
  const files = screen.getAllByTestId('work-file');
  expect(files).toHaveLength(count);
  expect(add(files)).toEqual(total(read));
  expect(figuresOf(screen.getByTestId('work-changes-total'))).toEqual(total(read));
});

it.each([[17, 5], [300, 9]])('folds %i files in %i places into rows that still add up to the total', (count, places) => {
  const read = manyFiles(count, places);
  render(drawn(read));
  const parts = screen.getAllByTestId('work-part');
  const rest = screen.queryAllByTestId('work-parts-rest');
  expect(parts).toHaveLength(5);
  expect(add([...parts.map((part) => within(part).getAllByRole('button')[0]!), ...rest])).toEqual(total(read));
  const open = parts[0]!;
  const inOpen = [...within(open).getAllByTestId('work-file'), ...within(open).queryAllByTestId('work-files-more')];
  expect(add(inOpen), 'the open place and its files agree').toEqual(figuresOf(within(open).getAllByRole('button')[0]!));
  expect(screen.getByTestId('work-newest')).toBeVisible();
});

it('calls a folder a folder once', () => {
  render(drawn(changesIn([{ of: folder('docs/old folder'), files: [counted('docs/old folder/a.md', 1, 0)] }, { of: folder('src'), files: [counted('src/a.ts', 1, 0)] }])));
  expect(screen.getByText('old folder')).toBeVisible();
  expect(screen.getByText('src folder')).toBeVisible();
});

it('unfolds the other places and folds them around the one that is pressed', () => {
  render(drawn(manyFiles(300, 9)));
  fireEvent.click(screen.getByTestId('work-parts-rest'));
  const all = screen.getAllByTestId('work-part');
  expect(all).toHaveLength(9);
  const last = all.at(-1)!;
  const key = last.dataset.part;
  fireEvent.click(within(last).getAllByRole('button')[0]!);
  const five = screen.getAllByTestId('work-part');
  expect(five).toHaveLength(5);
  expect(five.at(-1)!.dataset.part).toBe(key);
  expect(within(five.at(-1)!).getAllByRole('button')[0]!).toHaveAttribute('aria-expanded', 'true');
});

it('moves no row while the task goes on, and starts from the largest when it is chosen again', () => {
  const at = (small: number) => changesIn([{ of: folder('docs'), files: [counted('docs/a.md', small, 0)] }, { of: concept('cart'), files: [counted('cart/a.ts', 40, 0)] }]);
  const paths = () => screen.getAllByTestId('work-file').map((row) => row.dataset.path);
  const { rerender, unmount } = render(drawn(at(1)));
  rerender(drawn(at(400)));
  expect(paths()).toEqual(['cart/a.ts', 'docs/a.md']);
  expect(screen.getAllByTestId('work-file')[1]).toHaveTextContent('+400');
  unmount();
  render(drawn(at(400)));
  expect(paths()).toEqual(['docs/a.md', 'cart/a.ts']);
});

it('says what overlaps by the file, the number of files or the part, then the other task alone, and counts further tasks', () => {
  const read = changesIn([
    { of: concept('cart'), files: [counted('cart/total.ts', 3, 3)], sharedWith: [
      { task: 'A', shares: { kind: 'files', paths: ['cart/total.ts'] } },
      { task: 'B', shares: { kind: 'part' } },
      { task: 'C', shares: { kind: 'part' } },
      { task: 'gone', shares: { kind: 'part' } },
    ] },
  ]);
  render(drawn(read));
  expect(screen.getAllByTestId('work-overlap').map((line) => line.textContent)).toEqual(['Another task also changed total.tsTask A', 'Another task also changed Cart totalTask B']);
  expect(screen.getByText('1 more')).toBeVisible();
});

it('says in place of figures why a file has none, and of a deleted one that it is', () => {
  const lines = [{ kind: 'binary' }, { kind: 'binary' }, { kind: 'not-counted', why: 'secret-name' }, { kind: 'not-counted', why: 'filter' }] as const;
  const names = ['shot.png', 'lib.wasm', 'key.pem', 'big.dat'];
  render(drawn(changesIn([{ of: folder(''), files: [...names.map((name, index) => counted(name, 0, 0, { lines: lines[index]! })), counted('old.ts', 0, 9, { how: { kind: 'deleted' }, changedAt: null })] }])));
  const said = Object.fromEntries(screen.getAllByTestId('work-file').map((row) => [row.dataset.path, row.textContent]));
  expect(said).toMatchObject({ 'shot.png': expect.stringMatching(/image$/), 'lib.wasm': expect.stringMatching(/binary$/), 'key.pem': expect.stringMatching(/not read$/), 'big.dat': expect.stringMatching(/not counted$/), 'old.ts': 'old.tsdeleted−9' });
  expect(screen.getByText('Top folder')).toBeVisible();
});

it('calls only the newest file just now, and only within its minute', () => {
  const read = changesIn([{ of: folder('src'), files: [counted('src/a.ts', 1, 0), counted('src/b.ts', 5, 0)] }]);
  const { rerender } = render(drawn(read));
  expect(screen.getAllByText('just now')).toHaveLength(1);
  expect(screen.getByText('just now').closest('li')).toHaveAttribute('data-path', 'src/a.ts');
  rerender(drawn(read, NOW + 60_000));
  expect(screen.queryByText('just now')).toBeNull();
});

it('has a sentence of its own for each reason it knows nothing', () => {
  const reasons: NotRead[] = ['not-made', 'gone', 'rebasing', 'merging', 'bisecting', 'no-start', 'unreadable', 'late'];
  const { rerender } = render(drawn(null));
  const said = [screen.getByTestId('work-changes-said').textContent];
  for (const why of reasons) {
    rerender(drawn({ kind: 'not-read', why }));
    said.push(screen.getByTestId('work-changes-said').textContent);
  }
  rerender(drawn(changesIn([])));
  said.push(screen.getByTestId('work-changes-said').textContent);
  rerender(drawn({ kind: 'unread', why: 'not-granted' }));
  said.push(screen.getByTestId('work-changes-said').textContent);
  expect(new Set(said).size).toBe(reasons.length + 3);
});

it('writes in the title bar the figures and the overlaps the panel would show', () => {
  const read = changesIn([{ of: concept('cart'), files: [counted('a.ts', 12_345, 1_204)], sharedWith: [{ task: 'A', shares: { kind: 'part' } }, { task: 'gone', shares: { kind: 'part' } }] }]);
  const Marks = () => useResultMarks('2 left out', read, taskName).map(({ key, shown }) => <span key={key} data-testid={`mark-${key}`}>{shown}</span>);
  render(<>{drawn(read)}<IntlProvider locale="en" messages={en}><Marks /></IntlProvider></>);
  expect([...document.querySelectorAll<HTMLElement>('[data-testid^="mark-"]')].map(({ textContent }) => textContent)[0]).toBe('2 left out');
  expect(screen.getByTestId('mark-lines')).toHaveTextContent('+12k−1,204');
  expect(screen.getByTestId('work-changes-total')).toHaveTextContent('+12k−1,204');
  expect(screen.getByTestId('mark-overlap')).toHaveTextContent(String(screen.getAllByTestId('work-overlap').length));
});

it('does not call a task unchanged where some of its files could not be compared', () => {
  const none = changesIn([]);
  const { rerender } = render(drawn(none));
  const unchanged = screen.getByTestId('work-changes-said').textContent;
  rerender(drawn({ ...none, total: { ...none.total, extent: 'at-least' } }));
  expect(screen.getByTestId('work-changes-said').textContent).not.toBe(unchanged);
  rerender(drawn({ ...manyFiles(3, 1), total: { files: 3, added: 21, removed: 9, extent: 'at-least' } }));
  expect(screen.getByTestId('work-changes-total')).toHaveTextContent('At least 3 changed files');
});

it('opens every file: the rest of a place at a press, and a file out of sight with its place when the arrows reach it', () => {
  Element.prototype.scrollIntoView = () => undefined;
  const read = manyFiles(300, 9);
  const { rerender } = render(drawn(read));
  const [first] = screen.getAllByTestId('work-part');
  fireEvent.click(within(first!).getByTestId('work-files-more'));
  const whole = within(first!).getAllByTestId('work-file');
  expect(whole.length).toBeGreaterThan(30);
  expect(within(whole[5]!).getByRole('button'), 'the first file that came has the keyboard').toHaveFocus();

  const hidden = read.files.filter(({ place }) => place === 8).at(-1)!.path;
  rerender(drawn(read, NOW, { ...NO_FILE, openPath: hidden }));
  const row = screen.getAllByTestId('work-file').find(({ dataset }) => dataset.path === hidden)!;
  expect(within(row).getByRole('button')).toHaveAttribute('aria-pressed', 'true');
});

it('says of a file what became of it unless it is new, which its mark tells, then that it was open last, then that it changed just now', () => {
  const read = changesIn([{ of: folder('src'), files: [
    counted('src/new.ts', 9, 0, { how: { kind: 'new' }, changedAt: new Date(NOW - 5_000).toISOString() }),
    counted('src/moved.ts', 1, 1, { how: { kind: 'renamed', before: 'src/old.ts' }, changedAt: null }),
    counted('src/gone.ts', 0, 4, { how: { kind: 'deleted' }, changedAt: null }),
  ] }]);
  const { rerender } = render(drawn(read, NOW, { ...NO_FILE, lastPath: 'src/new.ts' }));
  const words = () => screen.getAllByTestId('work-file').map((row) => within(row).queryAllByTestId('work-file-word').map(({ textContent }) => textContent));
  expect(words()).toEqual([['last opened', 'just now'], ['deleted'], ['renamed']]);
  rerender(drawn(read, NOW, { ...NO_FILE, lastPath: 'src/gone.ts' }));
  expect(words()).toEqual([['just now'], ['deleted', 'last opened'], ['renamed']]);
});

it('says which commits are in the main branch, and nothing where Atlas has not seen them there', () => {
  const read = changesIn([{ of: folder('src'), files: [counted('src/a.ts', 1, 0)] }]);
  const { rerender } = render(drawn({ ...read, landed: 'whole' }));
  expect(screen.getByTestId('work-landed')).toHaveTextContent('Its commits are merged into the main branch.');
  rerender(drawn({ ...read, landed: 'partly' }));
  expect(screen.getByTestId('work-landed')).toHaveTextContent('Some of its commits are merged into the main branch.');
  rerender(drawn(read));
  expect(screen.queryByTestId('work-landed')).toBeNull();
});

it('opens the file read last with its button, or the first, and closes the open one with the same button', () => {
  const read = changesIn([{ of: folder('src'), files: [counted('src/a.ts', 1, 0), counted('src/b.ts', 2, 0)] }]);
  const [press, close] = [vi.fn(), vi.fn()];
  const button = () => fireEvent.click(screen.getByTestId('work-see-changes'));
  const { rerender } = render(drawn(read, NOW, { ...NO_FILE, press, close }));
  button();
  rerender(drawn(read, NOW, { ...NO_FILE, lastPath: 'src/a.ts', press, close }));
  button();
  rerender(drawn(read, NOW, { ...NO_FILE, lastPath: 'src/no-longer-changed.ts', press, close }));
  button();
  expect(press.mock.calls).toEqual([['src/b.ts'], ['src/a.ts'], ['src/b.ts']]);
  rerender(drawn(read, NOW, { ...NO_FILE, openPath: 'src/a.ts', press, close }));
  expect(screen.getByTestId('work-see-changes')).toHaveTextContent('Close the changes');
  button();
  expect([press.mock.calls.length, close.mock.calls.length]).toEqual([3, 1]);
});
