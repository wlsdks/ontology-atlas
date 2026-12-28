/** While a command is typed, the list over the box says which there are, and the keyboard never leaves the box. */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { box, newClaude, openPanel, resetPanel, waitFor, write } from '@/tests/helpers/panel-over-talk';

afterEach(resetPanel);

async function typing(text: string, claude = newClaude()) {
  await openPanel({}, claude);
  act(() => box().focus());
  write(text);
  return claude;
}
const nameOf = (row: HTMLElement) => row.firstElementChild!.textContent;
const rows = () => screen.queryAllByRole('option').map(nameOf);
const active = () => screen.queryAllByRole('option', { selected: true }).map(nameOf);
const key = (name: string) => fireEvent.keyDown(box(), { key: name });
const isOpen = () => screen.queryByTestId('talk-commands')?.getAttribute('data-surface-state') === 'entered';

it('runs the one that stands first, or the one the arrows moved to', async () => {
  const claude = await typing('/comp');
  expect(rows()).toEqual(['/compact']);
  key('Enter');
  await waitFor(() => expect(claude.asked).toEqual(['/compact']));
  expect(box().value).toBe('');
  expect(isOpen()).toBe(false);
});

it('moves with the arrows and tells whoever hears the box which row that is', async () => {
  await typing('/');
  expect(active()).toEqual(['/context']);
  key('ArrowDown');
  expect(active()).toEqual(['/usage']);
  expect(document.getElementById(box().getAttribute('aria-activedescendant')!)).toHaveTextContent('/usage');
  key('ArrowUp');
  key('ArrowUp');
  expect(active()).toEqual(['/context']);
  expect(box()).toHaveFocus();
});

it('writes only the name for Tab, so that words can follow', async () => {
  const claude = await typing('/comp');
  key('Tab');
  expect(box().value).toBe('/compact ');
  expect(isOpen()).toBe(false);
  expect(claude.asked).toEqual([]);
});

it('closes for Escape, keeps what was typed, and opens for the next command', async () => {
  await typing('/comp');
  key('Escape');
  expect(isOpen()).toBe(false);
  expect(box().value).toBe('/comp');
  write('/compa');
  expect(isOpen()).toBe(false);
  write('/');
  expect(screen.queryByTestId('talk-commands-in-terminal'), 'a lone slash runs nothing').toBeNull();
  write('');
  write('/c');
  expect(isOpen()).toBe(true);
});

it('sends a command that it does not list as it was typed', async () => {
  const claude = await typing('/cost');
  expect(isOpen()).toBe(false);
  expect(screen.getByTestId('talk-commands-in-terminal')).toHaveTextContent('talk.commands:');
  key('Enter');
  await waitFor(() => expect(claude.asked).toEqual(['/cost']));
});

it("lists the person's own after the everyday ones, and a press runs one", async () => {
  const claude = newClaude();
  claude.talk.next.commands = [{ name: 'merge', what: 'Land a branch.' }];
  await typing('/me', claude);
  await waitFor(() => expect(rows()).toEqual(['/memory', '/merge']));
  const merge = screen.getByRole('option', { name: /merge/u });
  expect(merge).toHaveTextContent('Land a branch.');
  fireEvent.click(merge);
  await waitFor(() => expect(claude.asked).toEqual(['/merge']));
});

it('sends a whole command that only begins one of their own, which Tab writes whole', async () => {
  const claude = newClaude();
  claude.talk.next.commands = [{ name: 'new-post', what: 'Write a post.' }];
  await typing('/new', claude);
  await waitFor(() => expect(rows()).toEqual(['/new-post']));
  expect(active()).toEqual([]);
  key('Tab');
  expect(box().value).toBe('/new-post ');
  write('/new');
  key('Enter');
  await waitFor(() => expect(claude.asked).toEqual(['/new']));
});

it('writes the rest of one of their own that is begun, and runs it for the next Enter', async () => {
  const claude = newClaude();
  claude.talk.next.commands = [{ name: 'merge', what: 'Land a branch.' }];
  await typing('/mer', claude);
  await waitFor(() => expect(rows()).toEqual(['/merge']));
  key('Enter');
  expect(box().value).toBe('/merge');
  expect(active()).toEqual(['/merge']);
  expect(claude.asked).toEqual([]);
  key('Enter');
  await waitFor(() => expect(claude.asked).toEqual(['/merge']));
});

it('does for Send what it does for Enter', async () => {
  const claude = newClaude();
  claude.talk.next.commands = [{ name: 'merge', what: 'Land a branch.' }];
  await typing('/mer', claude);
  await waitFor(() => expect(rows()).toEqual(['/merge']));
  expect(screen.getByTestId('talk-commands')).toHaveTextContent('commandList.footWrites:{"command":"/merge"}');
  const send = screen.getByTestId('talk-send');
  expect(fireEvent.mouseDown(send), 'the keyboard stays in the box').toBe(false);
  fireEvent.click(send);
  expect(box().value).toBe('/merge');
  fireEvent.click(send);
  await waitFor(() => expect(claude.asked).toEqual(['/merge']));
});

it('writes the command that a word of their language finds, and runs it for the next Enter', async () => {
  const claude = newClaude();
  claude.talk.next.commands = [{ name: 'recap', what: 'Ein Überblick.' }];
  await typing('/über', claude);
  await waitFor(() => expect(rows()).toEqual(['/recap']));
  expect(screen.getByTestId('talk-commands')).toHaveTextContent('commandList.footWrites:{"command":"/recap"}');
  key('Enter');
  expect(box().value).toBe('/recap');
  expect(claude.asked).toEqual([]);
  key('Enter');
  await waitFor(() => expect(claude.asked).toEqual(['/recap']));
});

it('writes for Tab the first that fits, also one that only its line finds', async () => {
  const claude = newClaude();
  claude.talk.next.commands = [{ name: 'merge', what: 'Land a branch.' }];
  await typing('/land', claude);
  await waitFor(() => expect(rows()).toEqual(['/merge']));
  key('Tab');
  expect(box().value).toBe('/merge ');
});

it('says of a command that it does not know that it goes out as it stands', async () => {
  const claude = await typing('/zzz');
  expect(screen.getByTestId('talk-commands-in-terminal')).toHaveTextContent('talk.commandUnknown');
  key('Enter');
  await waitFor(() => expect(claude.asked).toEqual(['/zzz']));
});
