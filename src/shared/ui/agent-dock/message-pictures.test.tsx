/** The pictures of a message that was sent before Atlas last started. */
import { act, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import type { TalkPictureOutput } from '@/shared/contract/sent-pictures';
import { pictureLines } from '@/shared/lib/agent-chat/chat-pictures';
import { tellPicturesDeleted } from '@/shared/lib/agent-chat/pictures-deleted';
import { invokeOf } from '@/tests/helpers/fake-operations';

import en from '../../../../messages/en.json';
import { MessagePictures } from './message-pictures';

const FOLDER = '/data/sent-pictures';
const rust = vi.hoisted(() => ({ asked: [] as string[], answer: async (): Promise<TalkPictureOutput> => ({ kind: 'gone' }) }));
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...await original<typeof import('@tauri-apps/api/core')>(),
  invoke: (name: string, input?: unknown) => invokeOf({
    talk_picture: ({ file }) => {
      rust.asked.push(file);
      return rust.answer();
    },
  })(name, input),
}));

const sent = (number: number, file: string, words = 'Look') => `${words} [Image ${number}]\n\n[Image ${number}]: @"${FOLDER}/${file}.png"`;
const shown: TalkPictureOutput = { kind: 'shown', mediaType: 'image/png', picture: btoa('a picture') };
const draw = (...texts: string[]) =>
  render(<IntlProvider locale="en" messages={en}>{texts.map((text, at) => <MessagePictures key={at} text={text} />)}</IntlProvider>);
const addresses = () => screen.queryAllByRole('img').map((picture) => picture.getAttribute('src'));

beforeEach(() => {
  act(tellPicturesDeleted);
  rust.asked = [];
  rust.answer = async () => shown;
  let made = 0;
  URL.createObjectURL = vi.fn(() => `blob:${(made += 1)}`);
  URL.revokeObjectURL = vi.fn();
});

it('shows each picture again by its file, though both messages call theirs the first', async () => {
  draw(sent(1, 'picture-a'), sent(1, 'picture-b'), sent(1, 'picture-a', 'Again'));
  await waitFor(() => expect(addresses()).toEqual(['blob:1', 'blob:2', 'blob:1']));
  expect(rust.asked).toEqual([`${FOLDER}/picture-a.png`, `${FOLDER}/picture-b.png`]);
  const made = vi.mocked(URL.createObjectURL).mock.calls[0]![0] as Blob;
  expect([made.type, made.size]).toEqual(['image/png', 'a picture'.length]);
});

it('asks for one at a time, and for none that no line names', async () => {
  let answer = (_: TalkPictureOutput) => {};
  rust.answer = () => new Promise((resolve) => (answer = resolve));
  draw('I wrote [Image 1] myself', sent(1, 'picture-a'), sent(2, 'picture-b'));
  await waitFor(() => expect(rust.asked).toHaveLength(1));
  await act(async () => answer(shown));
  await waitFor(() => expect(rust.asked).toHaveLength(2));
  await act(async () => answer({ kind: 'gone' }));
  expect(addresses()).toEqual(['blob:1']);
});

it('shows nothing of what was deleted, also where the answer comes after', async () => {
  let answer = (_: TalkPictureOutput) => {};
  draw(sent(1, 'picture-a'));
  await waitFor(() => expect(addresses()).toHaveLength(1));
  rust.answer = () => new Promise((resolve) => (answer = resolve));
  draw(sent(2, 'picture-b'));
  await waitFor(() => expect(rust.asked).toHaveLength(2));
  act(tellPicturesDeleted);
  await act(async () => answer(shown));
  expect(addresses()).toEqual([]);
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
});

it('names no picture of an earlier message to the agent', async () => {
  draw(sent(1, 'picture-a'));
  await waitFor(() => expect(addresses()).toHaveLength(1));
  expect(pictureLines('And [Image 1]?')).toBeNull();
});

it('lets a picture go with the last message that shows it, and shows it again later', async () => {
  const first = draw(sent(1, 'picture-a'), sent(1, 'picture-a', 'Again'));
  await waitFor(() => expect(addresses()).toEqual(['blob:1', 'blob:1']));
  const second = draw(sent(1, 'picture-a'));
  first.unmount();
  expect(URL.revokeObjectURL).not.toHaveBeenCalled();
  second.unmount();
  expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:1');
  draw(sent(1, 'picture-a'));
  await waitFor(() => expect(addresses()).toEqual(['blob:2']));
});
