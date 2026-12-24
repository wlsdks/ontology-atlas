import { openChanges, openOriginals, refresh } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const diffButton = (path: string) => screen.getByRole('button', { name: `Show diff: ${path}` });

async function openFiles(mode?: string) {
  const page = await openChanges();
  await openOriginals();
  fireEvent.click(screen.getByTestId('briefing-source-browser'));
  await screen.findByTestId('briefing-ready');
  if (mode) {
    page.setMode(mode);
    refresh();
    await waitFor(() => expect(page.bridge.calls('git_change_briefing').length).toBeGreaterThan(1));
    await screen.findByTestId('briefing-ready');
  }
  return page;
}

describe('Changes page file list', () => {
  it('finds a file beyond the first batch by search and keeps the query on the chosen file', async () => {
    await openFiles('long');
    fireEvent.click(screen.getByTestId('briefing-area-mcp'));
    const search = screen.getByRole('searchbox', { name: 'Find a changed file' });
    fireEvent.change(search, { target: { value: 'TOOL-60' } });
    fireEvent.click(diffButton('mcp/src/tool-60.ts'));
    await waitFor(() => expect(screen.getByTestId('briefing-file-position')).toHaveTextContent('File 1 of 1'));
    expect(search).toHaveValue('TOOL-60');
    expect(diffButton('mcp/src/tool-60.ts')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.change(search, { target: { value: 'not-a-changed-file' } });
    expect(within(screen.getByTestId('briefing-file-list')).queryAllByRole('button')).toHaveLength(0);
    fireEvent.change(search, { target: { value: '' } });
    expect(diffButton('mcp/src/tool-60.ts')).toBeInTheDocument();
  });

  it('refreshes history instead of retrying an expired patch snapshot', async () => {
    const page = await openFiles();
    const range = screen.getByTestId('briefing-range').textContent;
    fireEvent.click(screen.getByTestId('briefing-group-elements/checkout-service'));
    page.setMode('stale');
    fireEvent.click(diffButton('src/features/checkout/service.ts'));
    const patch = await screen.findByRole('region', { name: 'Diff: src/features/checkout/service.ts' });
    await waitFor(() => expect(patch).toHaveTextContent('changed while it was being read'));
    page.setMode('changed-head');
    const before = page.bridge.calls('git_change_briefing').length;
    fireEvent.click(within(patch).getByRole('button', { name: 'Refresh' }));
    await waitFor(() => expect(page.bridge.calls('git_change_briefing')).toHaveLength(before + 1));
    await waitFor(() => expect(screen.getByTestId('briefing-source-browser')).toHaveFocus());
    await screen.findByTestId('briefing-overview');
    expect(screen.getByTestId('briefing-range')).toHaveTextContent(range!);
    fireEvent.click(await screen.findByTestId('briefing-group-elements/checkout-service'));
    fireEvent.click(diffButton('src/features/checkout/service.ts'));
    await waitFor(() => expect(screen.getByTestId('briefing-patch')).toHaveTextContent('+limit = 20'));
    expect(page.bridge.calls('git_change_briefing_patch').at(-1)?.args.head).toBe('f'.repeat(40));
  });

  it('keeps the file list beside one comparison across the Commits view and returns to groups', async () => {
    await openFiles();
    fireEvent.click(screen.getByTestId('briefing-group-elements/checkout-service'));
    expect(screen.getByTestId('briefing-overview').closest('[hidden]')).not.toBeNull();
    expect(screen.getByTestId('briefing-file-list')).toBeInTheDocument();
    fireEvent.click(diffButton('src/features/checkout/service.ts'));
    await waitFor(() => expect(screen.getByTestId('briefing-patch')).toHaveTextContent('+limit = 20'));
    expect(screen.getByTestId('briefing-file-list')).toBeInTheDocument();
    fireEvent.click(screen.getByRole('radio', { name: 'Commits' }));
    expect(screen.getByRole('button', { name: /author claim: changed checkout/ })).toBeInTheDocument();
    expect(screen.queryByTestId('briefing-file-list')).toBeNull();
    fireEvent.click(screen.getByRole('radio', { name: 'Files' }));
    await waitFor(() => expect(screen.getByTestId('briefing-patch')).toHaveTextContent('+limit = 20'));
    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    await waitFor(() => expect(screen.getByTestId('briefing-group-elements/checkout-service')).toHaveFocus());
    expect(screen.queryByTestId('briefing-patch')).toBeNull();
  });

  it('keeps an expanded file list when a group is left and opened again, and after a route away', async () => {
    const page = await openFiles('many');
    fireEvent.click(screen.getByTestId('briefing-area-mcp'));
    fireEvent.click(within(screen.getByTestId('briefing-file-list')).getByRole('button', { name: 'Show 21 more files' }));
    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    await waitFor(() => expect(screen.getByTestId('briefing-area-mcp')).toHaveFocus());
    fireEvent.click(screen.getByTestId('briefing-area-mcp'));
    expect(diffButton('mcp/src/tool-60.ts')).toBeInTheDocument();
    await page.leaveAndReturn();
    await openOriginals();
    expect(await screen.findByRole('button', { name: 'Show diff: mcp/src/tool-60.ts' })).toBeInTheDocument();
  });

  it('navigates filtered files and keeps the current comparison when it is filtered out', async () => {
    await openFiles('many');
    fireEvent.click(screen.getByTestId('briefing-area-mcp'));
    const search = screen.getByRole('searchbox', { name: 'Find a changed file' });
    fireEvent.change(search, { target: { value: 'tool-5' } });
    fireEvent.click(diffButton('mcp/src/tool-50.ts'));
    await waitFor(() => expect(screen.getByTestId('briefing-patch')).toHaveTextContent('diff --git a/mcp/src/tool-50.ts b/mcp/src/tool-50.ts'));
    fireEvent.click(screen.getByRole('button', { name: 'Next matching file' }));
    await screen.findByRole('region', { name: 'Diff: mcp/src/tool-51.ts' });
    fireEvent.change(search, { target: { value: 'no-such-file' } });
    expect(screen.getByRole('region', { name: 'Diff: mcp/src/tool-51.ts' })).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Previous matching file' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Next matching file' })).toBeDisabled();
    fireEvent.change(search, { target: { value: '' } });
    expect(screen.getByRole('button', { name: 'Next file' })).toBeEnabled();
  });
});
