import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FIXTURE_VAULT } from '@/tests/e2e/fixture-vault';
import { DAY_ONE_TEXT } from '@/tests/e2e/library/library-day-one-fixture';

const files = { ...FIXTURE_VAULT, ...DAY_ONE_TEXT };
const home = () => screen.getByTestId('library-index-home');
const openWiki = () => openLibrary({ files, address: '/en/library/?tab=wiki' });

describe('Library places', () => {
  it('leaves focus on the new place after Sources and back on Wiki', async () => {
    await openWiki();
    press(await screen.findByTestId('library-open-sources'));
    await waitFor(() => expect(home()).toHaveTextContent('Overview'));
    await waitFor(() => expect(home()).toHaveFocus());
    press(screen.getByTestId('library-sources-back'));
    await waitFor(() => expect(home()).toHaveTextContent('Find evidence'));
    await waitFor(() => expect(home()).toHaveFocus());
  });

  it('keeps an open source open across a switch, and a held key does not press the place it lands on', async () => {
    await openWiki();
    press(await screen.findByTestId('library-open-sources'));
    press((await screen.findAllByRole('button', { name: /settlement-policy\.md/ }))[0]);
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'source'));
    press(screen.getByTestId('library-sources-back'));
    await waitFor(() => expect(home()).toHaveFocus());
    expect(fireEvent.keyDown(home(), { key: 'Enter', repeat: true })).toBe(false);
    expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'source');
    fireEvent.keyUp(window, { key: 'Enter' });
    expect(fireEvent.keyDown(home(), { key: 'Enter' })).toBe(true);
    press(home());
    await screen.findByTestId('library-question-desk');
  });

  it('lands the search link to the other place on its first match', async () => {
    await openWiki();
    const index = await screen.findByTestId('library-index');
    fireEvent.change(index.querySelector('input')!, { target: { value: 'settlement-policy' } });
    press(await screen.findByTestId('library-search-other-half'));
    await waitFor(() => expect(screen.getByTestId('library-source-list').querySelector('[data-row-index="0"]')).toHaveFocus());
  });
});
