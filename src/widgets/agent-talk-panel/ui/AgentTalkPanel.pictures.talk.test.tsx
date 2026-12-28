/** A picture pasted into the message box: seen there and in the conversation, and told to the agent as a file. */
import { fireEvent, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';

import { box, openPanel, press, resetPanel, transcript, waitFor, write } from '@/tests/helpers/panel-over-talk';

const kept = vi.hoisted(() => ({ files: [] as string[], isRefused: false }));
vi.mock('@/shared/lib/atlas-client/act', async (original) => ({
  ...await original<typeof import('@/shared/lib/atlas-client/act')>(),
  offerAndPress: async () => {
    if (kept.isRefused) return { kind: 'failed', failure: { code: 'talk-picture-keep-no-picture' } };
    const number = kept.files.length + 1;
    const file = `/tmp/atlas-pictures-x/picture-${number}.png`;
    kept.files.push(file);
    return { kind: 'ok', value: [{ kind: 'done', did: { file, number } }] };
  },
}));

const pasted = () => {
  const picture = new File(['x'], 'image.png', { type: 'image/png' });
  fireEvent.paste(box(), { clipboardData: { getData: () => '', items: [{ kind: 'file', type: 'image/png', getAsFile: () => picture }] } });
};
const pictures = () => screen.queryAllByRole('img').length;

beforeEach(() => {
  URL.createObjectURL = () => 'blob:picture';
  kept.isRefused = false;
});
afterEach(resetPanel);

it('shows the picture in the box and in the conversation, and tells the agent its file and the person no path', async () => {
  const { claude } = await openPanel();
  write('What is');
  box().setSelectionRange(7, 7);
  pasted();
  await waitFor(() => expect(box()).toHaveValue(`What is [Image ${kept.files.length}] `));
  const number = kept.files.length;
  expect(pictures()).toBe(1);
  press(`${box().value}here?`);
  await waitFor(() => expect(claude.asked).toEqual([`What is [Image ${number}] here?\n\n[Image ${number}]: @"${kept.files.at(-1)}"`]));
  await waitFor(() => expect(transcript()).toContain(`What is [Image ${number}] here?`));
  expect(transcript()).not.toContain('atlas-pictures');
  expect(pictures(), 'in the conversation alone').toBe(1);
});

it('takes a picture out of the message, and says where one was not kept', async () => {
  await openPanel();
  write('Look');
  pasted();
  await waitFor(() => expect(pictures()).toBe(1));
  fireEvent.click(within(screen.getByTestId('message-pictures')).getByRole('button'));
  expect(box().value.trim()).toBe('Look');
  expect(pictures()).toBe(0);
  kept.isRefused = true;
  pasted();
  await screen.findByTestId('picture-lost');
  expect(box().value.trim()).toBe('Look');
});
