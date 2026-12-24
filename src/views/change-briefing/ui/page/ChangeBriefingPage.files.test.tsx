import { openChanges, openOriginals, refresh } from '@/tests/helpers/change-briefing-page-harness';
import { fireEvent, screen, waitFor, within } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

const diffButton = (path: string) => screen.getByRole('button', { name: `Show diff: ${path}` });
const evidence = () => screen.getByRole('region', { name: 'Code changes' });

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

type Invoke = (command: string, args: Record<string, unknown>) => Promise<unknown>;
/** Rust's answer to which concepts the files touch, replaced. */
const saying = (files: (asked: number) => Promise<unknown>) => (invoke: Invoke): Invoke => async (command, args) => {
  const question = args.question as { ask?: string; paths?: string[] } | undefined;
  return question?.ask === 'concepts-of' ? files(question.paths!.length) : invoke(command, args);
};

describe('Changes page files', () => {
  it.each<[string, (asked: number) => Promise<unknown>]>([
    ['two code folders answer to the paths', async asked => ({ answer: 'concepts-of', files: Array.from({ length: asked }, () => ({ kind: 'not-looked-at', why: 'several-folders' })) })],
    ['the question fails', () => Promise.reject(new Error('gone'))],
  ])('says the files were not looked for, never that no concept cites them, when %s', async (_, files) => {
    await openChanges({ wrap: saying(files) });
    await openOriginals();
    fireEvent.click(screen.getByTestId('briefing-source-browser'));
    const overview = await screen.findByTestId('briefing-overview');
    const group = within(overview).getByTestId('briefing-group-not-looked-at');
    expect(group).toHaveTextContent('Not looked for');
    expect(overview).toHaveTextContent('0 files matched to a concept · 0 not matched · 2 files not looked for on the map');
    expect(within(overview).queryByTestId('briefing-group-unmapped')).toBeNull();
    fireEvent.click(group);
    expect(within(evidence()).getByRole('heading', { name: 'Not looked for' })).toBeInTheDocument();
    expect(within(evidence()).queryByRole('link', { name: 'Show concept on map' })).toBeNull();
  });

  it('reads grouped source evidence and actual changed lines, then the net comparison', async () => {
    await openFiles();
    const group = screen.getByTestId('briefing-group-elements/checkout-service');
    fireEvent.click(group);
    await waitFor(() => expect(evidence()).toHaveFocus());
    fireEvent.click(diffButton('src/features/checkout/service.ts'));
    await waitFor(() => expect(screen.getByTestId('briefing-patch').textContent).toContain('-limit = 10\n+limit = 20'));
    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    await waitFor(() => expect(screen.getByTestId('briefing-group-elements/checkout-service')).toHaveFocus());
    expect(screen.getByTestId('briefing-group-elements/checkout-service')).toHaveAttribute('aria-pressed', 'false');
    fireEvent.click(screen.getByTestId('briefing-group-elements/checkout-service'));
    fireEvent.click(screen.getByTestId('briefing-comparison'));
    fireEvent.click(await screen.findByTestId('briefing-net-paths'));
    fireEvent.click(await screen.findByRole('button', { name: 'Show diff: outside-period.ts' }));
    await waitFor(() => expect(screen.getByRole('region', { name: 'Diff: outside-period.ts' })).toHaveTextContent('outside-period.ts'));
  });

  it.each([
    ['binary', 'binary'],
    ['truncated', '32 KiB'],
    ['revert', 'same in both commits'],
  ])('keeps surrounding evidence when the file comparison is %s', async (mode, says) => {
    const page = await openFiles();
    page.setMode(mode);
    fireEvent.click(screen.getByTestId('briefing-group-elements/checkout-service'));
    fireEvent.click(diffButton('src/features/checkout/service.ts'));
    await waitFor(() => expect(evidence()).toHaveTextContent(says));
    fireEvent.click(screen.getByRole('radio', { name: 'Commits' }));
    expect(screen.queryByRole('region', { name: 'Code changes' })).toBeNull();
    expect(screen.getByRole('button', { name: /author claim: changed checkout/ })).toBeInTheDocument();
  });

  it('offers a retry when a file comparison fails, and keeps the commits', async () => {
    const page = await openFiles();
    page.setMode('patch-error');
    fireEvent.click(screen.getByTestId('briefing-group-elements/checkout-service'));
    fireEvent.click(diffButton('src/features/checkout/service.ts'));
    await screen.findByRole('button', { name: 'Retry diff' });
    fireEvent.click(screen.getByRole('radio', { name: 'Commits' }));
    expect(screen.getByRole('button', { name: /author claim: changed checkout/ })).toBeInTheDocument();
  });

  it('does not insert an obsolete file comparison into a newly selected group', async () => {
    const page = await openFiles();
    fireEvent.click(screen.getByTestId('briefing-group-elements/checkout-service'));
    page.bridge.probe.holdCommand = '_patch';
    page.bridge.probe.hold = true;
    fireEvent.click(diffButton('src/features/checkout/service.ts'));
    await screen.findByText('Reading the diff for this file…');
    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    fireEvent.click(screen.getByTestId('briefing-group-unmapped'));
    // Only a comparison already asked for can be released late.
    await waitFor(() => expect(page.bridge.calls('git_change_briefing_patch')).toHaveLength(1));
    page.bridge.probe.release();
    await waitFor(() => expect(page.bridge.probe.hold).toBe(false));
    expect(screen.queryByTestId('briefing-patch')).toBeNull();
    expect(screen.getByTestId('briefing-group-unmapped')).toHaveAttribute('aria-pressed', 'true');
  });

  it('narrows unmapped evidence by literal source area and expands every counted file', async () => {
    await openFiles('many');
    fireEvent.click(screen.getByTestId('briefing-group-unmapped'));
    fireEvent.click(screen.getByRole('button', { name: 'mcp · 61' }));
    expect(within(evidence()).getAllByRole('button', { name: /^Show diff: mcp\// })).toHaveLength(40);
    fireEvent.click(within(evidence()).getByRole('button', { name: 'Show 21 more files' }));
    expect(within(evidence()).getAllByRole('button', { name: /^Show diff: mcp\// })).toHaveLength(61);
    await waitFor(() => expect(diffButton('mcp/src/tool-40.ts')).toHaveFocus());
    fireEvent.click(within(evidence()).getByRole('button', { name: 'By folder' }));
    expect(screen.getByRole('button', { name: 'mcp · 61' })).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(screen.getByRole('button', { name: 'All changes not matched to a concept' }));
    expect(within(evidence()).getByRole('button', { name: 'Show diff: 한글/unmapped.ts' })).toBeInTheDocument();
  });

  it('opens a literal source area from the overview and returns focus to its entry', async () => {
    await openFiles('many');
    fireEvent.click(screen.getByTestId('briefing-area-mcp'));
    expect(within(evidence()).getByRole('heading', { name: 'mcp' })).toBeInTheDocument();
    expect(within(evidence()).getAllByRole('button', { name: /^Show diff: mcp\// })).toHaveLength(40);
    expect(within(evidence()).queryByRole('button', { name: 'Show diff: 한글/unmapped.ts' })).toBeNull();
    fireEvent.click(diffButton('mcp/src/tool-0.ts'));
    await screen.findByTestId('briefing-patch');
    expect(screen.getByTestId('briefing-file-list')).toBeInTheDocument();
    fireEvent.click(diffButton('mcp/src/tool-1.ts'));
    await screen.findByRole('region', { name: 'Diff: mcp/src/tool-1.ts' });
    fireEvent.click(screen.getByRole('button', { name: 'Back to list' }));
    await waitFor(() => expect(screen.getByTestId('briefing-area-mcp')).toHaveFocus());
    expect(screen.getByTestId('briefing-area-mcp')).toHaveAttribute('aria-pressed', 'false');
  });

  it('steps through a long diff by its file navigation, scoped to its area', async () => {
    await openFiles('long');
    fireEvent.click(screen.getByTestId('briefing-area-mcp'));
    fireEvent.click(diffButton('mcp/src/tool-0.ts'));
    await waitFor(() => expect(screen.getByTestId('briefing-patch')).toHaveTextContent('value259'));
    const navigation = screen.getByRole('navigation', { name: 'Files in this group' });
    expect(within(navigation).getByRole('button', { name: 'Previous file' })).toBeDisabled();
    const next = () => within(screen.getByRole('navigation', { name: 'Files in this group' })).getByRole('button', { name: 'Next file' });
    next().focus();
    fireEvent.click(next());
    await screen.findByRole('region', { name: 'Diff: mcp/src/tool-1.ts' });
    await waitFor(() => expect(next()).toHaveFocus());
    fireEvent.click(next());
    await screen.findByRole('region', { name: 'Diff: mcp/src/tool-2.ts' });
    expect(screen.getByTestId('briefing-file-list')).toBeInTheDocument();
    fireEvent.click(diffButton('mcp/src/tool-39.ts'));
    await screen.findByRole('region', { name: 'Diff: mcp/src/tool-39.ts' });
    fireEvent.click(next());
    await waitFor(() => expect(screen.getByTestId('briefing-file-position')).toHaveTextContent('File 41 of 61'));
    expect(diffButton('mcp/src/tool-40.ts')).toHaveAttribute('aria-pressed', 'true');
    fireEvent.click(diffButton('mcp/src/tool-60.ts'));
    await waitFor(() => expect(next()).toBeDisabled());
    expect(screen.getByTestId('briefing-file-position')).toHaveTextContent('File 61 of 61');
    fireEvent.click(screen.getByTestId('briefing-comparison'));
    fireEvent.click(await screen.findByTestId('briefing-net-paths'));
    fireEvent.click(await screen.findByRole('button', { name: 'Show diff: outside-period.ts' }));
    await screen.findByRole('region', { name: 'Diff: outside-period.ts' });
    expect(screen.queryByRole('navigation', { name: 'Files in this group' })).toBeNull();
  });
});
