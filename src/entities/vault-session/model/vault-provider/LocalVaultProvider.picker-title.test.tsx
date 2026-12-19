import { act, fireEvent, render } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { expect, it, vi } from 'vitest';

import en from '../../../../../messages/en.json';
import ja from '../../../../../messages/ja.json';
import ko from '../../../../../messages/ko.json';
import zh from '../../../../../messages/zh.json';

const pick = vi.hoisted(() => vi.fn(async (_title?: string) => null));
vi.mock('@/shared/lib/vault-folder/native-vault/tauri-vault-location', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  pickTauriVaultDirectory: pick,
}));

import { LocalVaultProvider, useLocalVaultActions } from './LocalVaultProvider';

function Door() {
  const { open } = useLocalVaultActions();
  return <button type="button" onClick={() => void open()}>open</button>;
}

it('titles the system folder window in the language of the screen', async () => {
  const titles = new Set<string | undefined>();
  for (const [locale, messages] of Object.entries({ en, ko, ja, zh })) {
    const screen = render(
      <IntlProvider locale={locale} messages={messages} timeZone="UTC"><LocalVaultProvider><Door /></LocalVaultProvider></IntlProvider>,
    );
    await act(async () => { fireEvent.click(screen.getByText('open')); });
    titles.add(pick.mock.lastCall?.[0]);
    screen.unmount();
  }
  expect(titles).not.toContain(undefined);
  expect(titles.size, 'one title per language').toBe(4);
});
