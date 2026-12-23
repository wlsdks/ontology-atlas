import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { act, screen, waitFor } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const files = {
  'sources/one.md': '# One\n', 'sources/two.md': '# Two\n', 'sources/three.md': '# Three\n',
  'wiki/refunds.md': '---\ntitle: Refunds\nsources:\n  - sources/one.md\n---\n\n## Facts\n\n- A fact.\n',
};

const state = () => screen.getByTestId('library-page').getAttribute('data-library-state');
const openSource = (name: string) => press(screen.getByTestId(`library-source-sources/${name}`));
const chosen = () => screen.getByTestId('library-source-list').querySelector('[aria-current="true"]')?.getAttribute('data-testid') ?? null;
const address = () => decodeURIComponent(window.location.search);
const back = () => act(async () => { window.history.back(); await new Promise((resolve) => setTimeout(resolve, 50)); });

describe('Back in the Wiki', () => {
  it('walks back through the sources opened one after another, each named in the address', async () => {
    await openLibrary({ files, address: '/en/library/?tab=sources' });
    await screen.findByTestId('library-source-sources/one.md');
    for (const name of ['one.md', 'two.md', 'three.md']) {
      openSource(name);
      await waitFor(() => expect(address()).toContain(name));
    }
    await back();
    await waitFor(() => expect(chosen()).toBe('library-source-sources/two.md'));
    await back();
    await waitFor(() => expect(chosen()).toBe('library-source-sources/one.md'));
    await back();
    await waitFor(() => expect(state()).toBe('nothing-open'));
    expect(screen.getByTestId('library-index-home')).toHaveAttribute('aria-current', 'page');
  });

  it('opens the source the address names, and gives it back after another screen', async () => {
    const page = await openLibrary({ files, address: '/en/library/?tab=sources&source=sources/two.md' });
    await waitFor(() => expect(chosen()).toBe('library-source-sources/two.md'));
    await page.away();
    await page.back();
    await waitFor(() => expect(chosen()).toBe('library-source-sources/two.md'));
  });
});

describe('the Sources place entered from Check results', () => {
  it('shows the overview its row marks, not the results of the place just left', async () => {
    await openLibrary({ files, address: '/en/library/?tab=wiki' });
    press(await screen.findByTestId('library-open-report'));
    await waitFor(() => expect(state()).toBe('report'));
    press(screen.getByTestId('library-open-sources'));
    await screen.findByTestId('library-sources');
    console.log('CURRENT', screen.getByTestId('library-index-home').outerHTML.slice(0, 600), state());
    expect(screen.queryByTestId('library-report-pane')).toBeNull();
    expect(state()).toBe('nothing-open');
  });
});
