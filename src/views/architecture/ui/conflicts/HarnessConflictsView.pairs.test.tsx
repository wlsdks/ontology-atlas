import { fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, describe, expect, it, vi } from 'vitest';

import enMessages from '../../../../../messages/en.json';
import type { HarnessConflicts } from '@/entities/harness-conflicts';
import type {
  ComparedBranch,
  ConflictFile,
  ConflictPair,
  ConflictSide,
  HarnessConflictsRead,
} from '@/shared/lib/harness-conflicts/tauri-harness-conflicts';
import { pressedSession } from '@/shared/lib/navigation/session-arrival';
import { waitFor } from '@/tests/helpers/wait-for';

const clipboard = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock('@/shared/lib/clipboard/copy-text', () => ({
  copyText: async (text: string) => {
    clipboard.texts.push(text);
    return true;
  },
}));

import { HarnessConflictsView } from './HarnessConflictsView';

type Read = Extract<HarnessConflictsRead, { state: 'read' }>;

const side = (branch: string, patch: Partial<ConflictSide> = {}): ConflictSide => ({
  branch,
  path: `/Users/probe/storefront/.claude/worktrees/${branch.replace(/\W+/g, '-')}`,
  head: '4be19ac',
  committedAtMs: Date.UTC(2026, 11, 14, 9, 0),
  agent: null,
  inProgress: false,
  uncommittedFiles: 0,
  ...patch,
});

const file = (path: string, patch: Partial<ConflictFile> = {}): ConflictFile => ({
  path,
  kind: 'text',
  hunks: [],
  morePlaces: [],
  commitsA: [{ hash: '4be19ac', subject: 'feat(cart): keep the coupon when the cart is merged' }],
  commitsB: [{ hash: 'c07d2e1', subject: 'fix(cart): drop expired coupons before the total' }],
  ...patch,
});

/** As the engine sends a long side: its first 40 lines, and how many more there were. */
const LONG = Array.from({ length: 46 }, (_, index) => `  lines.push(format(cart.items[${index}], locale));`);
const COUPON = file('src/features/cart/lib/cart-total.ts', {
  hunks: [
    { lineA: 12, lineB: 12, a: ['const coupons = merge();'], b: ['const coupons = filter();'], before: ['const coupons = cart.coupons;'], moreA: 0, moreB: 0, moreBefore: 0 },
    { lineA: 48, lineB: 51, a: LONG.slice(0, 40), b: ['  return sum(lines);'], before: [], moreA: 6, moreB: 0, moreBefore: 0 },
  ],
});

const pair = (a: ConflictSide, b: ConflictSide, files: ConflictFile[], patch: Partial<ConflictPair> = {}): ConflictPair => ({
  id: `${a.branch}|${b.branch}`, a, b, bIsBase: false, quiet: [], files, ...patch,
});
const compared = (from: ConflictSide): ComparedBranch => ({ branch: from.branch, path: from.path, agent: from.agent, ahead: 1 });

const A = side('feat/cart-merge', { agent: 'claudeCode' });
const B = side('fix/coupon-dates', { head: 'c07d2e1', agent: 'codex' });
const BASE = side('main', { path: null, head: 'e5529af' });
const COLLIDING = pair(A, B, [COUPON]);

const read = (patch: Partial<Read> = {}): Read => ({
  state: 'read', readAtMs: Date.UTC(2026, 11, 14, 9, 14), base: 'main', branches: 2,
  compared: [compared(A), compared(B)], pairs: [], clean: [], untried: [], ...patch,
});

const conflictsOf = (answer: HarnessConflictsRead, last: Read | null = answer.state === 'read' ? answer : null): HarnessConflicts => ({
  answer, last, refused: false, again: false, count: last ? last.pairs.length : null, drawn: true, compareAgain: vi.fn(),
});

const view = (conflicts: HarnessConflicts) => (
  <IntlProvider locale="en" messages={enMessages} timeZone="UTC" now={new Date(Date.UTC(2026, 11, 14, 10, 0))}>
    <HarnessConflictsView repoRoot="/Users/probe/storefront" openFolder="/Users/probe/storefront/atlas" conflicts={conflicts} />
  </IntlProvider>
);

const pairNamed = (name: RegExp) => screen.getByRole('button', { name });

afterEach(() => {
  clipboard.texts = [];
  pressedSession.write(null);
});

describe('HarnessConflictsView with colliding pairs', () => {
  it('walks the conflicts with the arrows, from the top of the map', () => {
    render(view(conflictsOf(read({ pairs: [COLLIDING, pair(side('chore/old-icons'), side('docs/returns'), [COUPON], { quiet: ['chore/old-icons'] })] }))));
    const first = pairNamed(/feat\/cart-merge and fix\/coupon-dates conflict in cart-total\.ts/);
    expect(first).toHaveAttribute('aria-current', 'true');
    first.focus();
    fireEvent.keyDown(first, { key: 'ArrowDown' });
    const quiet = pairNamed(/chore\/old-icons and docs\/returns.*No commit for 7 days: chore\/old-icons/);
    expect(quiet).toHaveFocus();
    expect(first).toHaveAttribute('tabindex', '-1');
    fireEvent.click(quiet);
    expect(quiet).toHaveAttribute('aria-current', 'true');
  });

  it("copies each side's own note only on its press, and says where to paste it", async () => {
    const lonely = side('docs/returns', { path: '/Users/probe/storefront-반품' });
    render(view(conflictsOf(read({ pairs: [COLLIDING, pair(lonely, A, [COUPON])] }))));
    fireEvent.click(screen.getByTestId('harness-conflicts-note-toggle'));
    expect(screen.getByTestId('harness-conflicts-note-a')).toHaveTextContent('Another branch conflicts with yours, `feat/cart-merge`.');
    expect(clipboard.texts).toEqual([]);

    fireEvent.click(screen.getByTestId('harness-conflicts-copy-b'));
    expect(await screen.findByText('Copied. Paste it into the Codex session working on fix/coupon-dates.')).toBeInTheDocument();
    expect(clipboard.texts).toHaveLength(1);
    expect(clipboard.texts[0]).toContain('Another branch conflicts with yours, `fix/coupon-dates`. It is `feat/cart-merge`');
    expect(clipboard.texts[0]).toContain('feat(cart): keep the coupon when the cart is merged');
    expect(clipboard.texts[0]).not.toContain('fix(cart): drop expired coupons');

    // No agent works in the second pair's first folder, so the answer names the folder instead.
    fireEvent.click(pairNamed(/docs\/returns/));
    fireEvent.click(screen.getByTestId('harness-conflicts-copy-a'));
    expect(await screen.findByText('Copied. Start an agent in /Users/probe/storefront-반품 and paste it there.')).toBeInTheDocument();
  });

  it('shows eight lines of a long side, then every line sent and how many there are, and Escape returns focus', async () => {
    render(view(conflictsOf(read({ pairs: [COLLIDING] }))));
    const shown = screen.getByTestId('harness-conflicts-file');
    expect(shown).toHaveTextContent('First 8 of 46 lines');
    expect(shown).not.toHaveTextContent('cart.items[8]');
    expect(screen.getAllByTestId('harness-conflicts-place')).toHaveLength(2);
    // The second place has no text before both, so nothing offers to open it.
    expect(within(shown).getAllByTestId('harness-conflicts-before')).toHaveLength(1);
    const all = screen.getByTestId('harness-conflicts-show-all');
    all.focus();
    fireEvent.click(all);
    const dialog = await screen.findByTestId('harness-conflicts-excerpt-dialog');
    expect(dialog).toHaveTextContent('First 40 of 46 lines');
    expect(dialog).toHaveTextContent('cart.items[39]');
    fireEvent.keyDown(dialog, { key: 'Escape' });
    await waitFor(() => expect(all).toHaveFocus());
  });

  it('offers no note for the base branch side of a collision that moved there', () => {
    render(view(conflictsOf(read({ branches: 1, compared: [compared(B)], pairs: [pair(B, BASE, [COUPON], { bIsBase: true })] }))));
    expect(screen.getByTestId('harness-conflicts-pair')).toHaveAccessibleName('fix/coupon-dates and main conflict in cart-total.ts');
    expect(screen.getByTestId('harness-conflicts-copy-a')).toBeInTheDocument();
    expect(screen.queryByTestId('harness-conflicts-copy-b')).toBeNull();
  });
});

describe('HarnessConflictsView on the way to Work', () => {
  it('opens the session of the pressed side by its folder, whichever program runs there', () => {
    render(view(conflictsOf(read({ pairs: [COLLIDING] }))));
    fireEvent.click(screen.getByRole('button', { name: 'Open the session on fix/coupon-dates in Work' }));
    expect(pressedSession.read()).toEqual({ worktreePath: B.path, repository: '/Users/probe/storefront', folders: ['/Users/probe/storefront/atlas'], others: [] });
  });

  it('offers nothing for a side where no agent runs, nor for the base branch', () => {
    render(view(conflictsOf(read({ pairs: [pair(side('feat/idle'), BASE, [COUPON], { bIsBase: true })] }))));
    expect(screen.getByTestId('harness-conflicts')).toHaveTextContent('feat/idle');
    expect(screen.queryByRole('button', { name: /in Work$/ })).toBeNull();
  });
});

describe('HarnessConflictsView between reads', () => {
  it('says a pair no longer collides in one line, and says nothing of a pair whose worktree went away', () => {
    const first = render(view(conflictsOf(read({ pairs: [COLLIDING] }))));
    first.rerender(view(conflictsOf(read())));
    expect(screen.getByTestId('harness-conflicts-settled')).toHaveTextContent('feat/cart-merge and fix/coupon-dates no longer conflict.');
    first.unmount();

    const second = render(view(conflictsOf(read({ pairs: [COLLIDING] }))));
    second.rerender(view(conflictsOf(read({ branches: 1, compared: [compared(A)] }))));
    expect(screen.getByTestId('harness-conflicts-settled')).toHaveTextContent('');
  });

  it('never calls a collision that moved to the base branch settled', () => {
    const shown = render(view(conflictsOf(read({ pairs: [COLLIDING] }))));
    shown.rerender(view(conflictsOf(read({ branches: 1, compared: [compared(B)], pairs: [pair(B, BASE, [COUPON], { bIsBase: true })] }))));
    expect(screen.getByTestId('harness-conflicts-settled')).toHaveTextContent('');
  });

  it('keeps the selected pair and shows its new lines after a session commits and still collides', () => {
    const other = pair(side('docs/returns'), A, [file('docs/returns.md', { kind: 'binary' })]);
    const shown = render(view(conflictsOf(read({ pairs: [COLLIDING, other] }))));
    fireEvent.click(pairNamed(/docs\/returns/));
    shown.rerender(view(conflictsOf(read({ pairs: [COLLIDING, { ...other, files: [file('docs/refunds.md', { kind: 'binary' })] }] }))));
    expect(screen.getByTestId('harness-conflicts-file-tab')).toHaveTextContent('docs/refunds.md');
    expect(pairNamed(/conflict in refunds\.md/)).toHaveAttribute('aria-current', 'true');
  });

  it('keeps the last pairs under a failed read, and a failure after a clean result never reads as no collision', () => {
    const last = read({ pairs: [COLLIDING] });
    const shown = render(view(conflictsOf({ state: 'failed', repository: 'storefront' }, last)));
    expect(screen.getByTestId('harness-conflicts-title')).toHaveTextContent(enMessages.harnessConflicts.failed.title);
    expect(screen.getAllByTestId('harness-conflicts-pair')).toHaveLength(1);
    expect(screen.getByTestId('harness-conflicts-status')).toHaveTextContent(/^Compared at \d/);
    shown.rerender(view(conflictsOf({ state: 'failed', repository: 'storefront' }, read())));
    expect(screen.getByTestId('harness-conflicts')).not.toHaveTextContent(enMessages.harnessConflicts.none.title);
  });
});
