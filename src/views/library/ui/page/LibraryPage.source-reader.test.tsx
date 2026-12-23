import { openLibrary, press } from '@/tests/helpers/library-page-harness';
import { screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const PROJECT = '---\nkind: project\nslug: refunds\ntitle: Refunds\n---\n\n# Refunds\n';
const PAGE = [
  '---', 'title: Refund rule', 'created_by: agent:claude', 'compiled_at: 2026-09-10', 'sources:', '  - sources/policy.md',
  'status: draft', 'summary: Refunds take two days.', '---', '',
  '## Summary', '', 'Refunds take two days.', '', '## Facts', '', '- Two business days. [[src:sources/policy.md#l3]]', '',
].join('\n');
const FILES = {
  'project.md': PROJECT,
  'wiki/refund.md': PAGE,
  'sources/policy.md': '# Policy\n\nRefunds go out in two business days.\n',
  'sources/empty.md': '',
};
const open = (path: string) => `/en/library/?tab=sources&source=${encodeURIComponent(path)}`;

describe('reading a source', () => {
  it('shows the file’s own lines, and the page that cites one opens from it', async () => {
    await openLibrary({ files: FILES, address: open('sources/policy.md') });
    const text = await screen.findByTestId('library-source-lines');
    expect(text).toHaveTextContent('Refunds go out in two business days.');
    const cited = await screen.findByTestId('library-source-cited');
    expect(cited).toHaveAttribute('data-anchor', 'l3');
    press(within(cited).getByRole('button', { name: 'Refund rule' }));
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'wiki'));
  });

  it('says that an empty file has no text, and offers no page to write from it', async () => {
    await openLibrary({ files: FILES, address: open('sources/empty.md') });
    expect(await screen.findByTestId('library-source-unreadable')).toHaveTextContent('This file has no text.');
    expect(screen.queryByTestId('library-source-compile')).toBeNull();
    expect(screen.queryByTestId('library-source-compile-blocked-door')).toBeNull();
  });
});

describe('adding sources', () => {
  it('opens the first one that came in, says how a renamed one is named, and leads to the earlier one', async () => {
    await openLibrary({
      files: FILES, address: '/en/library/?tab=sources',
      externalFiles: { '/desk/policy.md': '# Another policy\n', '/desk/fees.md': '# Fees\n' },
      sourcePick: { files: ['/desk/policy.md', '/desk/fees.md'] },
    });
    press(await screen.findByTestId('library-add-sources'));
    press(await screen.findByTestId('library-add-files'));
    const band = await screen.findByTestId('library-just-added');
    expect(band).toHaveTextContent('2 sources');
    expect(within(band).getByTestId('library-just-added-renamed')).toHaveTextContent('a source with that name was already here');
    expect(await screen.findByTestId('library-source-lines')).toHaveTextContent('Another policy');
    await waitFor(() => expect(screen.getAllByTestId('library-source-just-added')).toHaveLength(2));
    press(within(band).getByTestId('library-just-added-earlier'));
    await waitFor(() => expect(screen.getByTestId('library-source-lines')).toHaveTextContent('two business days'));
    expect(screen.queryByTestId('library-just-added')).toBeNull();
  });
});
