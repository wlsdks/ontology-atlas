/** The press beside the choice of an account on Agents, where a conversation on another account stands in the panel. */
import { act, screen } from '@testing-library/react';
import { afterEach, expect, it } from 'vitest';

import { box, inTalk, resetPanel, stands, userRows, waitFor, working, write } from '@/tests/helpers/panel-over-talk';

import { askForChosenAccount } from '../model/chat-on-chosen-account';

const named = (name: string) => ({ kind: 'of-the-list' as const, name });
/** A conversation that began at home, and the account a new one would begin on. */
async function chatAtHome(chosen: string) {
  const opened = await working('Tidy the notes.', { resumeLatest: true });
  opened.talk.next.account = (id) => named(id === null ? chosen : 'home');
  return opened;
}
const pressed = () => act(async () => askForChosenAccount());

afterEach(resetPanel);

it('begins a new chat with the words kept, and stays where the account is the chosen one', async () => {
  const { claude, talk } = await chatAtHome('home');
  await inTalk(() => claude.finish());
  await stands('ready');
  write('And the rest?');
  await pressed();
  expect(userRows()).toEqual(['Tidy the notes.']);

  talk.next.account = (id) => named(id === null ? 'work' : 'home');
  await pressed();
  await waitFor(() => expect(userRows()).toEqual([]));
  expect(box()).toHaveValue('And the rest?');
});

it('asks before it ends a turn that runs', async () => {
  const { talk } = await chatAtHome('work');
  await pressed();
  await screen.findByRole('alertdialog');
  expect(userRows()).toEqual(['Tidy the notes.']);
  expect(talk.did.ended).toEqual([]);
});
