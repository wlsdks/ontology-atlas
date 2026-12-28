/** The message box takes the keys that a program takes at its input line, and the program's own terminal is one press away. */
import { act, fireEvent, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { box, inTalk, newClaude, openPanel, panel, resetPanel, say, stands, userRows, waitFor, working, write } from '@/tests/helpers/panel-over-talk';

afterEach(resetPanel);

const key = (name: string, more: object = {}) => fireEvent.keyDown(box(), { key: name, ...more });
const caretAt = (at: number) => act(() => { box().focus(); box().setSelectionRange(at, at); });
const stops = (talk: { did: { stopped: unknown[] } }) => talk.did.stopped.length;
const turn = () => screen.getByTestId('talk-terminal-turn');

it('stops the turn for Escape and keeps what is written', async () => {
  const { talk } = await working();
  write('And then');
  expect(key('Escape'), 'nothing else hears it').toBe(false);
  await waitFor(() => expect(stops(talk)).toBe(1));
  expect(key('Escape'), 'nor a second tap').toBe(false);
  expect(stops(talk)).toBe(1);
  expect(box().value).toBe('And then');
});

it('leaves Escape to the panel at rest, and to a syllable that is being written', async () => {
  const { claude, talk } = await working();
  key('Escape', { isComposing: true, keyCode: 229 });
  expect(stops(talk)).toBe(0);
  await inTalk(() => claude.finish());
  await stands('ready');
  expect(key('Escape')).toBe(true);
  expect(stops(talk)).toBe(0);
});

it('brings back what was sent, the last first, and then what was being written', async () => {
  const { claude } = await openPanel();
  for (const words of ['Read the notes.', 'Tidy them.']) {
    await say(claude, words);
    await inTalk(() => claude.finish());
    await stands('ready');
  }
  write('Half');
  caretAt(2);
  key('ArrowUp');
  expect(box().value, 'the cursor goes to the beginning first').toBe('Half');
  caretAt(0);
  key('ArrowUp');
  expect(box().value).toBe('Tidy them.');
  key('ArrowUp');
  expect(box().value).toBe('Read the notes.');
  key('ArrowUp');
  expect(box().value).toBe('Read the notes.');
  key('ArrowDown');
  key('ArrowDown');
  expect(box().value).toBe('Half');
  key('ArrowDown');
  expect(box().value).toBe('Half');
});

it('changes the mode for Shift+Tab, and leaves Tab to the page', async () => {
  await openPanel();
  const mode = () => screen.getByTestId('talk-mode').textContent;
  const before = mode();
  expect(key('Tab', { shiftKey: true })).toBe(false);
  await waitFor(() => expect(mode()).not.toBe(before));
  key('Tab', { shiftKey: true });
  await waitFor(() => expect(mode()).toBe(before));
  expect(key('Tab')).toBe(true);
});

it('turns to the terminal of the conversation and back from one place', async () => {
  const { claude } = await openPanel();
  await say(claude, 'Read the notes.');
  fireEvent.click(turn());
  expect(await screen.findByTestId('standin-terminal')).toBeInTheDocument();
  expect(turn()).toHaveAttribute('aria-pressed', 'true');
  fireEvent.click(turn());
  expect(screen.queryByTestId('talk-terminal')).toBeNull();
  await waitFor(() => expect(box()).toHaveFocus());
});

it('says why the terminal did not start, and leaves what is written', async () => {
  const claude = newClaude({ refuses: () => 'talk-open-account-not-listed' });
  await openPanel({}, claude);
  write('Half');
  fireEvent.click(turn());
  await stands('error');
  expect(panel().textContent).toContain('trouble');
  expect(screen.queryByTestId('talk-terminal')).toBeNull();
  expect(turn()).toHaveAttribute('aria-busy', 'false');
  expect([userRows(), box().value]).toEqual([[], 'Half']);
});
