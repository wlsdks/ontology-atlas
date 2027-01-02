import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { beforeEach, expect, it, vi } from 'vitest';

import { invokeOf, type ActFakes } from '@/tests/helpers/fake-operations';

import en from '../../../../../messages/en.json';
import { StoredHereSettingsPictures } from './StoredHereSettingsPictures';

const rust = vi.hoisted(() => ({ held: { pictures: 3, sizeBytes: 2 * 1024 * 1024 } as unknown, acts: {} as ActFakes }));
vi.mock('@tauri-apps/api/core', async (original) => ({
  ...await original<typeof import('@tauri-apps/api/core')>(),
  Channel: class {
    onmessage: unknown;
    constructor(onmessage: unknown) {
      this.onmessage = onmessage;
    }
  },
  invoke: (name: string, input?: unknown) => invokeOf(rust.acts, async (other) => {
    if (other !== 'talk_pictures_held') throw new Error(other);
    if (rust.held === null) throw { code: 'talk-pictures-held-unread', class: 'changed', retry: { kind: 'never' } };
    return rust.held;
  })(name, input),
}));

const row = () => screen.getByTestId('app-settings-pictures');
const draw = () => render(<IntlProvider locale="en" messages={en}><StoredHereSettingsPictures /></IntlProvider>);
const pressTwice = async () => {
  const button = await screen.findByTestId('app-settings-pictures-delete');
  vi.useFakeTimers({ toFake: ['Date'] });
  fireEvent.click(button);
  vi.advanceTimersByTime(1000);
  fireEvent.click(button);
  vi.useRealTimers();
};

beforeEach(() => {
  rust.held = { pictures: 3, sizeBytes: 2 * 1024 * 1024 };
  rust.acts = {
    talk_pictures_delete: {
      offer: () => ({ shown: null }),
      press: () => {
        rust.held = { pictures: 0, sizeBytes: 0 };
        return [{ kind: 'done', did: null }];
      },
    },
  };
});

it('says how many there are and how long they stay, and deletes them on a second press', async () => {
  draw();
  await waitFor(() => expect(row()).toHaveTextContent('3 pictures, 2 MB. Kept for 30 days and up to 500 MB'));
  await pressTwice();
  await waitFor(() => expect(row()).toHaveTextContent('Deleted the pictures. Your messages stay.'));
  expect(screen.queryByTestId('app-settings-pictures-delete')).toBeNull();
});

it('says that one stayed, and keeps Delete', async () => {
  rust.acts = { talk_pictures_delete: { offer: () => ({ shown: null }), press: () => [{ kind: 'not-done', failure: { code: 'talk-pictures-delete-not-all', class: 'changed', retry: { kind: 'never' } } }] } } as ActFakes;
  draw();
  await pressTwice();
  await waitFor(() => expect(row()).toHaveTextContent('Could not delete every picture. Try again.'));
  expect(screen.getByTestId('app-settings-pictures-delete')).toBeInTheDocument();
});

it('takes an unread folder for no empty one', async () => {
  rust.held = null;
  draw();
  await waitFor(() => expect(row()).toHaveTextContent('Could not read how many pictures are stored.'));
});
