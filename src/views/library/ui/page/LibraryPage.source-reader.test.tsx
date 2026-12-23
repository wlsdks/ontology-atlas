import { openLibrary, press, prompted } from '@/tests/helpers/library-page-harness';
import { act, screen, waitFor, within } from '@testing-library/react';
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
  it('writes pages from every file that came in, from the line that says so', async () => {
    const page = await openLibrary({
      files: FILES, address: '/en/library/?tab=sources',
      externalFiles: { '/desk/fees.md': '# Fees\n', '/desk/hours.md': '# Hours\n' },
      sourcePick: { files: ['/desk/fees.md', '/desk/hours.md'] },
    });
    press(await screen.findByTestId('library-add-sources'));
    press(await screen.findByTestId('library-add-files'));
    const write = within(await screen.findByTestId('library-just-added')).getByTestId('library-just-added-compile');
    await waitFor(() => expect(write).toBeEnabled());
    press(write);
    await prompted(page.bridge);
    const sent = JSON.stringify(page.bridge.lines('session/prompt')[0]);
    expect(sent).toContain('sources/fees.md');
    expect(sent).toContain('sources/hours.md');
    expect(sent).not.toContain('- sources/policy.md');
  });
});

describe('an opened file that is not in the folder', () => {
  it.each([
    ['a source', open('sources/policy.md'), 'sources/policy.md', 'sources-overview'],
    ['a page', '/en/library/?page=wiki%2Frefund', 'wiki/refund.md', 'library-question-desk'],
  ])('gives %s that leaves the disk back to the home of its place, and says so', async (_what, address, path, home) => {
    const page = await openLibrary({ files: FILES, address });
    await screen.findByTestId(path.startsWith('wiki/') ? 'library-reading-pane' : 'library-source-reader');
    await act(async () => { await page.bridge.invoke('remove_vault_entry', { rootPath: page.bridge.root, relativePath: path, over: { text: FILES[path as keyof typeof FILES] } }); });
    await waitFor(() => expect(screen.getByTestId('library-page')).toHaveAttribute('data-library-state', 'nothing-open'));
    expect(await screen.findByTestId(home)).toBeVisible();
    expect(screen.getAllByText(/is no longer in/).length).toBeGreaterThan(0);
  });
});

describe('a page whose source changed', () => {
  it('is written again from the page itself, naming the source and the page', async () => {
    const page = await openLibrary({
      files: { ...FILES, 'wiki/refund.md': PAGE.replace('status: draft', `source_hash:\n  sources/policy.md: ${'f'.repeat(64)}\nstatus: draft`) },
      address: '/en/library/?page=wiki%2Frefund',
    });
    const rewrite = await screen.findByTestId('library-wiki-rewrite');
    await waitFor(() => expect(rewrite).toBeEnabled());
    press(rewrite);
    await prompted(page.bridge);
    const sent = JSON.stringify(page.bridge.lines('session/prompt')[0]);
    expect(sent).toContain('wiki/refund.md ← sources/policy.md');
  });
});
