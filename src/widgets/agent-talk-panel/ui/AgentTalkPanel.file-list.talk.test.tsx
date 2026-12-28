/** While a file is named behind an `@`, the list over the box says which there are, and the keyboard never leaves the box. */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { box, newClaude, openPanel, resetPanel, waitFor, write } from '@/tests/helpers/panel-over-talk';

afterEach(resetPanel);

const FILES = ['src/', 'my notes.md', 'src/app.ts', 'src/views/app.ts', '한글.md'];
const find = (typed: string) => FILES.filter((name) => name.includes(typed) && !(name === typed && name.endsWith('/')));

async function panelOver(files: typeof find | ((typed: string) => Promise<string[]>) = find, runtimeId = 'claude-acp') {
  const claude = newClaude();
  claude.talk.next.files = files;
  await openPanel({ runtimeId }, claude);
  act(() => box().focus());
  return claude;
}
const moveTo = (at: number, end = at) => {
  box().setSelectionRange(at, end);
  fireEvent.keyUp(box(), { key: 'ArrowLeft' });
};
const rows = () => screen.queryAllByRole('option').map((row) => row.firstElementChild!.getAttribute('title'));
const active = () => screen.queryAllByRole('option', { selected: true }).map((row) => row.firstElementChild!.getAttribute('title'));
const key = (name: string) => fireEvent.keyDown(box(), { key: name });
const isOpen = () => screen.queryByTestId('talk-files')?.getAttribute('data-surface-state') === 'entered';
const caret = () => [box().selectionStart, box().selectionEnd];

it('writes the marked name for Enter, which sends nothing until the next one', async () => {
  const claude = await panelOver();
  write('see @app');
  await waitFor(() => expect(rows()).toEqual(['src/app.ts', 'src/views/app.ts']));
  expect(document.getElementById(box().getAttribute('aria-activedescendant')!)).toHaveTextContent('app.tssrc/');
  key('ArrowDown');
  expect(active()).toEqual(['src/views/app.ts']);
  key('ArrowUp');
  key('Enter');
  expect(box().value).toBe('see @src/app.ts ');
  expect(isOpen()).toBe(false);
  expect(claude.asked).toEqual([]);
  key('Enter');
  await waitFor(() => expect(claude.asked).toEqual(['see @src/app.ts']));
});

it('works from the caret in the middle of a message and keeps what stands behind', async () => {
  await panelOver();
  write('see @app and tell me');
  expect(isOpen(), 'the caret stands at the end').toBe(false);
  moveTo(6);
  await waitFor(() => expect(isOpen()).toBe(true));
  key('Tab');
  expect(box().value).toBe('see @src/app.ts and tell me');
  expect(caret()).toEqual([16, 16]);
  expect(box()).toHaveFocus();
  moveTo(7);
  await waitFor(() => expect(isOpen()).toBe(true));
  moveTo(4, 9);
  expect(isOpen(), 'some of it is selected').toBe(false);
});

it('opens for no e-mail address', async () => {
  const asked: string[] = [];
  await panelOver((typed) => {
    asked.push(typed);
    return find(typed);
  });
  write('write to me@app');
  write('write to @app');
  await waitFor(() => expect(isOpen()).toBe(true));
  expect(asked).toEqual(['app']);
});

it('goes on within a folder that is picked, and a space keeps the folder', async () => {
  const claude = await panelOver((typed) => (typed.endsWith('/') ? [`${typed}inner.md`] : ['docs dir/']));
  write('see @do');
  await waitFor(() => expect(isOpen()).toBe(true));
  fireEvent.click(screen.getByRole('option'));
  expect(box().value).toBe('see @"docs dir/"');
  expect(caret()).toEqual([15, 15]);
  await waitFor(() => expect(rows()).toEqual(['docs dir/inner.md']));
  expect(screen.getByTestId('talk-files')).toHaveTextContent('fileList.footInFolder');
  key(' ');
  expect(box().value).toBe('see @"docs dir/" ');
  expect(isOpen()).toBe(false);
  expect(claude.asked).toEqual([]);
});

it('closes for Escape, keeps what was typed, and opens for the next file', async () => {
  await panelOver();
  write('@app');
  await waitFor(() => expect(isOpen()).toBe(true));
  key('Escape');
  expect(isOpen()).toBe(false);
  expect(box().value).toBe('@app');
  write('@app.');
  expect(isOpen()).toBe(false);
  write('@app. and @no');
  await waitFor(() => expect(rows()).toEqual(['my notes.md']));
  expect(isOpen()).toBe(true);
  key('Enter');
  expect(box().value).toBe('@app. and @"my notes.md" ');
});

it('takes for an early Enter the first of the names that come, and none of those before', async () => {
  let answer = (_names: string[]) => {};
  const claude = await panelOver((typed) => (typed === 'a' ? Promise.resolve(['a.md']) : new Promise((resolve) => { answer = resolve; })));
  write('@a');
  await waitFor(() => expect(isOpen()).toBe(true));
  write('@ab');
  key('Enter');
  expect(box().value).toBe('@ab');
  await act(async () => answer(['ab.md', 'abc.md']));
  expect(box().value).toBe('@ab.md ');
  write('@a');
  await waitFor(() => expect(isOpen()).toBe(true));
  write('@ab');
  key('Enter');
  write('@abc');
  await act(async () => answer(['abc.md']));
  expect(box().value, 'they typed on').toBe('@abc');
  expect(claude.asked).toEqual([]);
});

it('sends a word that fits no file as it stands', async () => {
  const claude = await panelOver();
  write('what is @param');
  await act(async () => {});
  expect(isOpen()).toBe(false);
  key('Enter');
  await waitFor(() => expect(claude.asked).toEqual(['what is @param']));
});

it('writes the path alone for Codex, as Codex does', async () => {
  await panelOver(find, 'codex-acp');
  write('see @한');
  await waitFor(() => expect(isOpen()).toBe(true));
  key('Enter');
  expect(box().value).toBe('see 한글.md ');
});
