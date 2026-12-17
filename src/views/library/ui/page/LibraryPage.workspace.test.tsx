import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { fireEvent, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { FIXTURE_VAULT } from '@/tests/e2e/fixture-vault';
import { DAY_ONE_TEXT } from '@/tests/e2e/library/library-day-one-fixture';

const files = { ...FIXTURE_VAULT, ...DAY_ONE_TEXT };

describe('Library workspace', () => {
  it('closing New wiki page preserves the source passage underneath', async () => {
    await openLibrary({ files });
    press((await screen.findAllByRole('button', { name: /settlement-policy\.md/ }))[0]);
    press(await screen.findByRole('button', { name: 'Settlement cycle' }));
    await screen.findByTestId('library-source-passage');
    press(screen.getByTestId('library-sources-back'));
    press(await screen.findByTestId('library-new-page'));
    await screen.findByRole('dialog', { name: 'New wiki page' });
    await waitFor(() => expect(screen.getByTestId('library-new-page-title')).toHaveFocus());
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'New wiki page' })).toBeNull());
    expect(screen.getByTestId('library-source-passage')).toBeInTheDocument();
  });
});
