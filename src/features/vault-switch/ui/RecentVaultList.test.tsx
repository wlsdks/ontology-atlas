import { cleanup, act, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import type { LocalFsHandleRecord } from '@/entities/local-fs-handle';
import enMessages from '../../../../messages/en.json';
import type { RecentVaultRow } from '../lib/recent-vault-row';
import type { TellRemovals } from '../model/use-removal-notes';
import { RecentVaultList } from './RecentVaultList';
import { CHIP_LABEL_MAX_CHARS, chipLabel } from './VaultSwitchChip';

/** Rows state what a folder holds and whether it opens, before it is pressed. */

const mocks = vi.hoisted(() => ({
  reachability: vi.fn<() => Record<string, string>>(() => ({})),
}));

vi.mock('../model/use-recent-vault-reachability', () => ({
  useRecentVaultReachability: () => mocks.reachability(),
}));

function record(name: string, extra: Partial<LocalFsHandleRecord> = {}): LocalFsHandleRecord {
  return {
    id: 'current',
    handle: { kind: 'directory', name } as unknown as FileSystemDirectoryHandle,
    desktopRootPath: `/Users/dana/${name}`,
    name,
    createdAt: 1,
    lastAccessedAt: Date.now() - 3 * 60 * 60 * 1000,
    ...extra,
  };
}

const takesNothing = async (removals: readonly unknown[]) => ({ removals: removals.map(() => ({ maps: [] as string[], codeFolders: [] as string[], unchecked: false })), unlisted: 0, undoLeft: false });
/** The dialog offers a removal once it has said what goes with it. */
const offered = () => waitFor(() => expect(screen.getAllByTestId('recent-vault-forget').at(-1)).toBeEnabled());

function renderList(records: LocalFsHandleRecord[], currentKey: string | null = null) {
  const onOpen = vi.fn();
  const onForget = vi.fn();
  const onLocate = vi.fn();
  render(
    <IntlProvider locale="en" messages={enMessages}>
      <RecentVaultList
        records={records}
        currentKey={currentKey}
        busy={false}
        onOpen={onOpen}
        onForget={onForget}
        onLocate={onLocate}
        tellRemovals={takesNothing}
      />
    </IntlProvider>,
  );
  return { onOpen, onForget, onLocate };
}

describe('RecentVaultList row facts', () => {
  it('states what the folder holds and when it was last open, not only its name', () => {
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready' });
    renderList([
      record('atlas', { docCount: 232, conceptCount: 41, countedAt: Date.now() }),
    ]);

    expect(screen.getByText(/232 documents/)).toBeTruthy();
    expect(screen.getByText(/41 concepts/)).toBeTruthy();
    expect(screen.getByText(/opened 3h ago/)).toBeTruthy();
    // The home folder reads as `~`; the full path stays one hover away.
    expect(screen.getByText('~/atlas').closest('[title]')?.getAttribute('title')).toBe('/Users/dana/atlas');
  });

  it('says the contents are not counted rather than printing a zero', () => {
    mocks.reachability.mockReturnValue({ '/Users/dana/legacy': 'ready' });
    renderList([record('legacy')]);

    expect(screen.getByText(/Not counted yet/)).toBeTruthy();
    expect(screen.queryByText(/0 documents/)).toBeNull();
  });

  it('carries the same facts in the accessible name', () => {
    // A name-only accessible name is the bare-name list for screen reader users.
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready' });
    renderList([
      record('atlas', { docCount: 232, conceptCount: 41, countedAt: Date.now() }),
    ]);

    const name = screen.getByTestId('recent-vault-open').getAttribute('aria-label') ?? '';
    expect(name).toContain('atlas');
    expect(name).toContain('232 documents');
    expect(name).toContain('opened 3h ago');
  });
});

describe('RecentVaultList past five folders', () => {
  it('shows five, then all of them in place, with the missing line still last', () => {
    const names = Array.from({ length: 7 }, (_, at) => `folder-${at + 1}`);
    mocks.reachability.mockReturnValue({ ...Object.fromEntries(names.map((name) => [`/Users/dana/${name}`, 'ready'])), '/Users/dana/gone': 'missing' });
    renderList([record('gone'), ...names.map((name) => record(name))]);

    expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(5);
    fireEvent.click(screen.getByRole('button', { name: 'Show all (7)' }));
    expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(7);
    expect(screen.getAllByTestId('recent-vault-open')[5]).toHaveFocus();
    expect(screen.getByTestId('recent-vault-list').lastElementChild).toBe(screen.getByTestId('recent-vault-missing-group'));
    fireEvent.click(screen.getByRole('button', { name: 'Show fewer' }));
    expect(screen.getAllByTestId('recent-vault-row')).toHaveLength(5);
  });

  it('counts a customer folder in its own documents and sources', () => {
    mocks.reachability.mockReturnValue({ '/Users/dana/acme': 'ready' });
    renderList([record('acme', { folderKind: 'fde', docCount: 4, conceptCount: 0, organizationDocumentCount: 1, taughtJobCount: 0, sourceCount: 2, countedAt: Date.now() })]);
    expect(screen.getByText('1 organization document · 2 sources')).toBeTruthy();
    cleanup();
    renderList([record('shop', { folderKind: 'fde', docCount: 2, conceptCount: 0, organizationDocumentCount: 0, taughtJobCount: 2, sourceCount: 0, countedAt: Date.now() })]);
    expect(screen.getByText('2 taught jobs · 0 sources')).toBeTruthy();
  });
});

describe('RecentVaultList reachability', () => {
  it('refuses to make a missing folder pressable, and says why', () => {
    mocks.reachability.mockReturnValue({ '/Users/dana/gone': 'missing' });
    renderList([record('gone')]);

    expect(screen.queryByTestId('recent-vault-open')).toBeNull();
    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));
    expect(screen.getByTestId('recent-vault-missing-review').textContent).toMatch(
      /no longer at the path Atlas remembers/,
    );
    expect(screen.queryByTestId('recent-vault-open')).toBeNull();
    // The action that *is* available on a folder that is gone.
    expect(screen.getByTestId('recent-vault-forget')).toBeTruthy();
  });

  it('says it could not check rather than implying the folder is fine', () => {
    mocks.reachability.mockReturnValue({});
    renderList([record('atlas')]);

    expect(screen.getByTestId('recent-vault-notice-unknown')).toBeTruthy();
    expect(screen.getByTestId('recent-vault-open')).toBeTruthy();
  });

  it('shows no notice at all on a folder that simply opens', () => {
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready' });
    renderList([record('atlas')]);

    expect(screen.queryByTestId('recent-vault-notice-ready')).toBeNull();
    expect(screen.getByTestId('recent-vault-open')).toBeTruthy();
  });
});

describe('RecentVaultList current folder', () => {
  it('marks the folder the last session had open', () => {
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready' });
    renderList([record('atlas-old'), record('atlas')], '/Users/dana/atlas');

    const rows = screen.getAllByTestId('recent-vault-row');
    expect(rows.map((row) => row.getAttribute('data-current'))).toEqual(['false', 'true']);
  });

  it('does not offer to forget the folder you were last in', () => {
    // Forget on the current folder would throw away where you were.
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready' });
    renderList([record('atlas')], '/Users/dana/atlas');

    expect(screen.queryByTestId('recent-vault-forget')).toBeNull();
  });
});

describe('RecentVaultList leaves no dead ends', () => {
  it('offers the picker on a folder that cannot be opened', () => {
    // A missing row also offers the picker, labelled for this folder.
    mocks.reachability.mockReturnValue({ '/Users/dana/gone': 'missing' });
    const { onLocate } = renderList([record('gone')]);

    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));
    const locate = screen.getByTestId('recent-vault-locate');
    fireEvent.click(locate);
    expect(onLocate).toHaveBeenCalledTimes(1);
  });

  it('offers no picker on a folder that opens perfectly well', () => {
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready' });
    renderList([record('atlas')]);

    expect(screen.queryByTestId('recent-vault-locate')).toBeNull();
  });

  it('offers forget on the folder you were last in when it cannot be opened', () => {
    // A current folder that cannot open may be forgotten.
    mocks.reachability.mockReturnValue({ '/Users/dana/gone': 'missing' });
    renderList([record('gone')], '/Users/dana/gone');

    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));
    expect(screen.getByTestId('recent-vault-forget')).toBeTruthy();
    expect(screen.getByTestId('recent-vault-locate')).toBeTruthy();
  });
});

/** Missing folders gather into one line at the end; nothing is removed without a press. */
describe('RecentVaultList gathers missing folders at the end', () => {
  const now = Date.now();
  const deadThenLive = [
    record('qa-run-a', { lastAccessedAt: now - 1 * 3600_000 }),
    record('qa-run-b', { lastAccessedAt: now - 2 * 3600_000 }),
    record('qa-run-c', { lastAccessedAt: now - 3 * 3600_000 }),
    record('atlas', { lastAccessedAt: now - 5 * 3600_000 }),
    record('atlas-notes', { lastAccessedAt: now - 30 * 3600_000 }),
  ];
  const reachability = {
    '/Users/dana/qa-run-a': 'missing',
    '/Users/dana/qa-run-b': 'missing',
    '/Users/dana/qa-run-c': 'missing',
    '/Users/dana/atlas': 'ready',
    '/Users/dana/atlas-notes': 'ready',
  };

  function renderGathered(
    onForgetAll?: (records: readonly LocalFsHandleRecord[]) => void,
    onReviewMissing?: (rows: readonly RecentVaultRow[]) => void,
    tellRemovals: TellRemovals = takesNothing,
  ) {
    const onForget = vi.fn();
    render(
      <IntlProvider locale="en" messages={enMessages}>
        <RecentVaultList
          records={deadThenLive}
          currentKey="/Users/dana/atlas"
          busy={false}
          onOpen={vi.fn()}
          onForget={onForget}
          onForgetAll={onForgetAll}
          onLocate={vi.fn()}
          onReviewMissing={onReviewMissing}
          tellRemovals={tellRemovals}
          footnote={<p data-testid="release-valve">release valve</p>}
        />
      </IntlProvider>,
    );
    return { onForget };
  }

  it('draws the live folders first and one line for the missing ones after them', () => {
    mocks.reachability.mockReturnValue(reachability);
    renderGathered();

    const list = screen.getByTestId('recent-vault-list');
    const rows = screen.getAllByTestId('recent-vault-row');
    expect(rows.map((row) => row.querySelector('[data-testid="recent-vault-name"]')?.textContent)).toEqual([
      'atlas',
      'atlas-notes',
    ]);
    const group = screen.getByTestId('recent-vault-missing-group');
    expect(group.getAttribute('data-count')).toBe('3');
    expect(group.textContent).toMatch(/3 folders not found/);
    // The line is the list's last child: nothing live sits below it.
    expect(list.lastElementChild).toBe(group);
    // Closed, it offers one action and no removals.
    expect(screen.queryAllByTestId('recent-vault-forget')).toHaveLength(1); // atlas-notes, a live row
    expect(screen.queryByTestId('recent-vault-missing-review')).toBeNull();
  });

  it('reviews them in a dialog on a page, where each stays removable on its own', async () => {
    mocks.reachability.mockReturnValue(reachability);
    const { onForget } = renderGathered(vi.fn());

    const toggle = screen.getByTestId('recent-vault-missing-toggle');
    expect(toggle.getAttribute('aria-haspopup')).toBe('dialog');
    fireEvent.click(toggle);
    const review = screen.getByTestId('recent-vault-missing-review');
    expect(review.getAttribute('role')).toBe('dialog');
    const missingRows = review.querySelectorAll('[data-testid="recent-vault-row"]');
    expect([...missingRows].map((row) => row.getAttribute('data-reachability'))).toEqual([
      'missing',
      'missing',
      'missing',
    ]);
    expect(review.textContent).toContain('/Users/dana/qa-run-b');
    expect(onForget).not.toHaveBeenCalled();

    await offered();
    const forgetB = [...review.querySelectorAll<HTMLButtonElement>('[data-testid="recent-vault-forget"]')].find(
      (button) => button.getAttribute('aria-label')?.includes('qa-run-b'),
    );
    fireEvent.click(forgetB!);
    expect(onForget).toHaveBeenCalledTimes(1);
    expect(onForget.mock.calls[0]?.[0].desktopRootPath).toBe('/Users/dana/qa-run-b');
  });

  it('hands the review to the caller that owns the dialog, as the rail popover does', () => {
    mocks.reachability.mockReturnValue(reachability);
    const onReviewMissing = vi.fn();
    renderGathered(vi.fn(), onReviewMissing);

    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));
    expect(onReviewMissing).toHaveBeenCalledTimes(1);
    expect(onReviewMissing.mock.calls[0]?.[0].map((row: RecentVaultRow) => row.path)).toEqual([
      '/Users/dana/qa-run-a',
      '/Users/dana/qa-run-b',
      '/Users/dana/qa-run-c',
    ]);
    expect(screen.queryByTestId('recent-vault-missing-review')).toBeNull();
  });

  it('forgets all of them in one call, only when that is pressed', async () => {
    mocks.reachability.mockReturnValue(reachability);
    const onForgetAll = vi.fn();
    const { onForget } = renderGathered(onForgetAll);

    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));
    expect(onForgetAll).not.toHaveBeenCalled();
    await offered();
    fireEvent.click(screen.getByTestId('recent-vault-forget-missing'));
    expect(onForget).not.toHaveBeenCalled();
    expect(onForgetAll).toHaveBeenCalledTimes(1);
    expect(onForgetAll.mock.calls[0]?.[0].map((entry: LocalFsHandleRecord) => entry.desktopRootPath)).toEqual([
      '/Users/dana/qa-run-a',
      '/Users/dana/qa-run-b',
      '/Users/dana/qa-run-c',
    ]);
  });

  it('forgets them one by one when the seat has no bulk forget', async () => {
    mocks.reachability.mockReturnValue(reachability);
    const { onForget } = renderGathered();

    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));
    await offered();
    fireEvent.click(screen.getByTestId('recent-vault-forget-missing'));
    expect(onForget).toHaveBeenCalledTimes(3);
  });

  it('says under each missing folder what goes with it, and beside Forget all what only that takes', async () => {
    mocks.reachability.mockReturnValue(reachability);
    let answer: (told: Awaited<ReturnType<TellRemovals>>) => void = () => undefined;
    const tellRemovals = vi.fn<TellRemovals>(() => new Promise((resolve) => { answer = resolve; }));
    renderGathered(vi.fn(), undefined, tellRemovals);
    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));

    const review = screen.getByTestId('recent-vault-missing-review');
    expect(within(review).getAllByTestId('recent-vault-forget')[0]).toBeDisabled();
    expect(screen.getByTestId('recent-vault-forget-missing')).toBeDisabled();
    expect(tellRemovals.mock.calls[0]?.[0].map((records) => records.length)).toEqual([1, 1, 1, 3]);

    const nothing = { maps: [], codeFolders: [], unchecked: false };
    await act(async () => answer({
      removals: [{ maps: ['/work/shop/docs/ontology'], codeFolders: [], unchecked: false }, nothing, nothing, { maps: ['/work/shop/docs/ontology'], codeFolders: ['/work/code'], unchecked: false }],
      unlisted: 0, undoLeft: false,
    }));
    const rows = within(review).getAllByTestId('recent-vault-row');
    expect(rows[0]).toHaveTextContent('shop/docs/ontology stays on the list, but after a restart Atlas can no longer read its code');
    expect(rows[1]).not.toHaveTextContent('stays on the list');
    const together = screen.getByTestId('recent-vault-forget-missing-note');
    expect(together).toHaveTextContent('After a restart Atlas can no longer read the code in work/code');
    expect(together).not.toHaveTextContent('stays on the list');
    expect(within(review).getAllByTestId('recent-vault-forget')[0]).toBeEnabled();
  });

  it('draws nothing, footnote included, until the probe has answered', () => {
    mocks.reachability.mockReturnValue(null as unknown as Record<string, string>);
    renderGathered();

    expect(screen.queryByTestId('recent-vault-list')).toBeNull();
    expect(screen.queryByTestId('release-valve')).toBeNull();
  });

  it('draws the footnote under the list once it is drawn', () => {
    mocks.reachability.mockReturnValue(reachability);
    renderGathered();

    const list = screen.getByTestId('recent-vault-list');
    expect(list.nextElementSibling).toBe(screen.getByTestId('release-valve'));
  });
});

describe('RecentVaultList keeps focus when a missing folder is forgotten', () => {
  const pageList = (records: LocalFsHandleRecord[]) => (
    <IntlProvider locale="en" messages={enMessages}>
      <RecentVaultList
        records={records}
        currentKey="/Users/dana/atlas"
        busy={false}
        onOpen={vi.fn()}
        onForget={vi.fn()}
        onLocate={vi.fn()}
        tellRemovals={takesNothing}
      />
    </IntlProvider>
  );
  const pressForget = async (name: string) => {
    await offered();
    const forget = [...screen.getByTestId('recent-vault-missing-review').querySelectorAll<HTMLButtonElement>('[data-testid="recent-vault-forget"]')].find(
      (button) => button.getAttribute('aria-label')?.includes(name),
    )!;
    act(() => forget.focus());
    fireEvent.click(forget);
  };

  it('a last missing folder forgotten while another is found again still lands focus on the list', async () => {
    const all = [record('atlas'), record('gone-a'), record('gone-b')];
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready', '/Users/dana/gone-a': 'missing', '/Users/dana/gone-b': 'missing' });
    const { rerender } = render(pageList(all));
    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));
    await pressForget('gone-a');

    // The removal is still being written when the other folder answers that it is back.
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready', '/Users/dana/gone-a': 'missing', '/Users/dana/gone-b': 'ready' });
    rerender(pageList(all));
    expect(screen.getByTestId('recent-vault-missing-group')).toHaveAttribute('data-count', '1');
    rerender(pageList(all.filter((known) => known.name !== 'gone-a')));

    await waitFor(() => expect(screen.queryByTestId('recent-vault-missing-group')).toBeNull());
    await waitFor(() => expect(screen.getAllByTestId('recent-vault-open')[0]).toHaveFocus());
  });

  it('a missing folder forgotten as a late answer lands keeps focus in the review', async () => {
    const all = [record('atlas'), record('gone-a'), record('gone-b'), record('gone-late')];
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready', '/Users/dana/gone-a': 'missing', '/Users/dana/gone-b': 'missing', '/Users/dana/gone-late': 'unknown' });
    const { rerender } = render(pageList(all));
    fireEvent.click(screen.getByTestId('recent-vault-missing-toggle'));
    await pressForget('gone-a');

    // A slow folder answers that it is gone in the same render the removal lands: the count holds.
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready', '/Users/dana/gone-b': 'missing', '/Users/dana/gone-late': 'missing' });
    rerender(pageList(all.filter((known) => known.name !== 'gone-a')));

    expect(screen.getByTestId('recent-vault-missing-group')).toHaveAttribute('data-count', '2');
    await waitFor(() => expect(screen.getByTestId('recent-vault-missing-review')).toHaveFocus());
  });
});

describe('the folder chip label keeps both ends of the name', () => {
  it('leaves a short name whole', () => {
    expect(chipLabel('atlas')).toBe('atlas');
  });

  it('cuts the middle, keeping the head that names it and the tail where siblings differ', () => {
    const long = 'ontology-atlas-customer-research-notes';
    const older = 'ontology-atlas-customer-research-notes-old';
    expect(chipLabel(long)).toBe('ontology-atlas\u2026esearch-notes');
    const a = chipLabel(long);
    const b = chipLabel(older);
    // Sibling names must not render identically - that is the defect being prevented.
    expect(a).not.toBe(b);
    for (const [name, label] of [[long, a], [older, b]]) {
      const [head, tail] = label.split('\u2026');
      expect(name.startsWith(head) && name.endsWith(tail)).toBe(true);
    }
    expect(a.length).toBeLessThanOrEqual(CHIP_LABEL_MAX_CHARS);
    expect(b.length).toBeLessThanOrEqual(CHIP_LABEL_MAX_CHARS);
  });
});

describe('RecentVaultList labels the count with the count\'s own age', () => {
  it('names how old the numbers are when that differs from the opening', () => {
    /* `openRecent` writes `lastAccessedAt` before the load that writes the counts. */
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready' });
    const now = Date.now();
    renderList([
      record('atlas', {
        lastAccessedAt: now - 60 * 1000,
        docCount: 184,
        conceptCount: 121,
        countedAt: now - 9 * 24 * 60 * 60 * 1000,
      }),
    ]);

    expect(screen.getByText(/opened 1m ago/)).toBeTruthy();
    expect(screen.getByText(/counted 1w ago/)).toBeTruthy();
    // And the same fact reaches a screen reader.
    const name = screen.getByTestId('recent-vault-open').getAttribute('aria-label') ?? '';
    expect(name).toContain('counted 1w ago');
  });

  it('says it once when the numbers are as old as the opening', () => {
    // On the ordinary path the ages match, so the row stays one line.
    mocks.reachability.mockReturnValue({ '/Users/dana/atlas': 'ready' });
    const now = Date.now();
    renderList([
      record('atlas', {
        lastAccessedAt: now - 60 * 1000,
        docCount: 12,
        conceptCount: 3,
        countedAt: now - 62 * 1000,
      }),
    ]);

    expect(screen.queryByText(/counted /)).toBeNull();
    expect(screen.getByText(/opened 1m ago/)).toBeTruthy();
  });
});
