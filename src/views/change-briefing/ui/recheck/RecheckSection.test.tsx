import { fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { IntlProvider } from 'use-intl';
import { describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';

vi.mock('@/shared/ui/routing/link', () => ({
  Link: ({ to, search, children, ...rest }: { to: string; search?: Record<string, string>; children: ReactNode }) => <a href={`${to}?${new URLSearchParams(search)}`} {...rest}>{children}</a>,
}));
import { LocalVaultProvider } from '@/entities/vault-session';
import { consumeQueuedAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import type { MapCheckRecheck } from '@/features/library-rounds';
import { buildRecheck, type Recheck } from '../../model/recheck';
import { rowKey, rowStand, triageRecheck, type ChangesBehind, type RecheckCauseInfo } from '../../model/recheck-triage';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { RecheckReading } from '../../model/use-recheck';
import type { RowChanges } from '../../model/recheck-changes';
import { RecheckSection } from './RecheckSection';

const git = vi.hoisted(() => ({ read: vi.fn(), look: vi.fn() }));
vi.mock('../../model/use-recheck-lines', () => ({ useRecheckLines: (changes: unknown) => (changes === null ? { lines: null, isRead: true } : git.read(changes)) }));
vi.mock('@/shared/lib/open-vault/git-look', async (actual) => ({ ...(await actual<object>()), lookAtGitAgain: git.look }));
import { useRecheckTabLabel } from './recheck-copy';

const nodes = [
  { id: 'capability:refund', title: 'Refund', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/refund'] },
  { id: 'capability:closure', title: 'Account closure', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/account-closure'] },
] as never;
const sample = buildRecheck({
  locale: 'en',
  nodes,
  reviewRows: [
    { slug: 'capabilities/account-closure', title: 'Account closure', reason: 'raised', note: 'How long do records stay?' },
    { slug: 'capabilities/refund', title: 'Refund', reason: 'changed-since-review', reviewedBy: 'dana' },
  ],
  stalePaths: new Map(),
});

/** jsdom lays nothing out, so it has no such method. */
const intoView = vi.fn();
Element.prototype.scrollIntoView = intoView;

/** The stands of the rows of these parts. */
const standsOf = (recheck: Recheck, keys: readonly string[]) => new Set(recheck.groups.flatMap((group) => group.rows).filter((row) => keys.includes(rowKey(row))).map(rowStand));

const everyStand = (recheck: Recheck) => new Set(recheck.groups.flatMap((group) => group.rows).map(rowStand));

const allTidied = (recheck: Recheck) => new Map<string, ChangesBehind>([...everyStand(recheck)].map((stand) => [stand, { onlyTidied: true, untidy: null }]));

const NOW = new Date('2026-12-17T09:00:00Z');

function boardFor(recheck: Recheck, extra: Partial<RecheckBoard> = {}, causes: ReadonlyMap<string, RecheckCauseInfo> = new Map()): RecheckBoard {
  return { triage: triageRecheck(recheck, causes, 'en', { behind: allTidied(recheck) }), settled: 0, readingCauses: false, ungrouped: false, causesUnread: false, check: vi.fn(), uncheckOf: () => null, checking: false, steady: true, areaOf: () => 'Vault index', changesOf: () => null, presses: {}, notices: {}, busy: new Set(), awaiting: new Set(), canWrite: true, hold: null, settle: vi.fn(), undo: vi.fn(), ...extra };
}

const AROUND = { root: '/work/atlas-code', connected: false, reached: true, cited: true };
const onOpenFolder = vi.fn();
const view = (reading: Omit<RecheckReading, 'intact' | 'searched' | 'unreached' | 'unread'> & Partial<RecheckReading>, locale: 'en' | 'ko' = 'en', board: RecheckBoard = boardFor(reading.recheck), onSeeMerged = vi.fn()) => (
  <IntlProvider locale={locale} messages={locale === 'ko' ? ko : en} now={NOW} timeZone="UTC">
    <LocalVaultProvider>
      <RecheckSection reading={{ unread: false, intact: 0, searched: [AROUND], unreached: [], ...reading }} board={board} onOpenFolder={onOpenFolder} onSeeMerged={onSeeMerged} />
    </LocalVaultProvider>
  </IntlProvider>
);

describe('Recheck', () => {
  it('opens with a person’s groups first, each row one plain line, and the selected row’s document and place in the side pane', () => {
    render(view({ recheck: sample, availability: 'measured', reading: false, mapCheck: null }));
    const section = screen.getByTestId('recheck-section');
    expect(section).toHaveAttribute('data-recheck-total', '2');
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('1 part to look at again, 1 to decide');
    const groups = screen.getAllByTestId('recheck-group');
    expect(groups.map((group) => within(group).getByTestId('recheck-row').textContent)).toEqual([
      'Account closureTo decideHow long do records stay?',
      'Refunddana checked it, and it changed afterwards',
    ]);
    const pane = screen.getByTestId('recheck-pane');
    expect(within(pane).getByRole('link', { name: 'Decide Account closure in its document' }).getAttribute('href')).toContain('slug=capabilities%2Faccount-closure&via=review');
    expect(screen.queryByTestId('recheck-pane-check'), 'no press here answers a question').not.toBeInTheDocument();
    expect(within(pane).getByRole('link', { name: 'Show Account closure on the map' }).getAttribute('href')).toContain('capability%3Aclosure');
    expect(screen.queryByTestId('recheck-pane-still-true')).not.toBeInTheDocument();
  });

  it('marks a changed document from here, and says what is written', () => {
    const board = boardFor(sample);
    render(view({ recheck: sample, availability: 'measured', reading: false, mapCheck: null }, 'en', board));
    fireEvent.click(screen.getByRole('button', { name: /^Refund/ }));
    expect(screen.getByTestId('recheck-pane')).toHaveTextContent('It does not commit.');
    fireEvent.click(screen.getByRole('button', { name: 'Mark Refund as still right' }));
    expect(board.check).toHaveBeenCalledWith(expect.objectContaining({ docSlug: 'capabilities/refund' }), undefined);
    expect(screen.queryByTestId('recheck-changes'), 'its code did not move').not.toBeInTheDocument();
  });

  it('keeps the chosen row, in sight in its group, when the person comes back from its document', () => {
    const many = Array.from({ length: 9 }, (_, at) => ({ id: `capability:c${at}`, title: `Concept ${at}`, kind: 'capability', projectIds: [], evidenceIds: [`capabilities/c${at}`] })) as never[];
    const recheck = buildRecheck({ locale: 'en', nodes: many, reviewRows: [], stalePaths: new Map(many.map((_, at) => [`capability:c${at}`, { path: `src/c${at}.ts`, gone: true }])) });
    const page = view({ recheck, availability: 'measured', reading: false, mapCheck: null });
    const { unmount } = render(page);
    fireEvent.click(screen.getByRole('button', { name: /3 more/ }));
    fireEvent.click(screen.getByRole('button', { name: /^Concept 8/ }));
    expect(screen.getByRole('link', { name: 'Open the document of Concept 8' }).getAttribute('href')).toContain('via=review');
    unmount();
    render(page);
    expect(screen.getByRole('button', { name: /^Concept 8/ })).toHaveAttribute('aria-pressed', 'true');
    expect(within(screen.getByTestId('recheck-pane')).getByRole('heading')).toHaveTextContent('Concept 8');
  });

  it('leaves every group as the person left it when they come back, the folded first one too', () => {
    const recheck = buildRecheck({ locale: 'en', nodes: [...nodes as never[], ...Array.from({ length: 7 }, (_, at) => ({ id: `capability:c${at}`, title: `Concept ${at}`, kind: 'capability', projectIds: [], evidenceIds: [`capabilities/c${at}`] }))] as never, reviewRows: [],
      stalePaths: new Map([
        ...['refund', 'closure'].map((id) => [`capability:${id}`, { path: `src/${id}.ts`, gone: false, commit: 'a'.repeat(40), changedAt: '2026-12-15T05:02:00Z' }] as const),
        ...Array.from({ length: 7 }, (_, at) => [`capability:c${at}`, { path: `src/c${at}.ts`, gone: false, commit: 'b'.repeat(40), changedAt: '2026-12-15T05:02:00Z' }] as const),
      ]) });
    const causes = new Map(['a', 'b'].map((commit) => [commit.repeat(40), { subject: `feat: ${commit}`, committedAt: '2026-12-16T05:02:00Z' }]));
    const page = view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(recheck, { triage: triageRecheck(recheck, causes, 'en', {}) }));
    const headers = () => screen.getAllByTestId('recheck-group').map((group) => within(group).getAllByRole('button')[0]!);
    const open = () => headers().map((header) => header.getAttribute('aria-expanded'));
    const first = render(page);
    expect(open()).toEqual(['true', 'false']);
    fireEvent.click(headers()[1]!);
    fireEvent.click(screen.getByRole('button', { name: /1 more/ }));
    first.unmount();
    const second = render(page);
    expect(open()).toEqual(['true', 'true']);
    expect(screen.queryByRole('button', { name: /1 more/ })).toBeNull();
    fireEvent.click(headers()[0]!);
    second.unmount();
    render(page);
    expect(open()).toEqual(['false', 'true']);
  });

  it('says before any press why a part cannot be marked on the default branch, and drafts the request that changes it', () => {
    const recheck = buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map([['capability:refund', { path: 'src/refund.ts', gone: false, commit: 'a'.repeat(40), changedAt: '2026-12-16T05:02:00Z' }]]) });
    const reading = { recheck, availability: 'measured', reading: false, mapCheck: null } as const;
    const { rerender } = render(view(reading, 'en', boardFor(recheck, { hold: { reason: 'branch', detail: 'main' } })));
    const note = screen.getByTestId('recheck-hold');
    expect(note).toHaveTextContent('This can be saved only on a working branch. This folder is on main.');
    expect(screen.getByTestId('recheck-pane-still-true').nextElementSibling, 'under the button it is about').toBe(note);
    expect(screen.queryByTestId('recheck-still-true')).toBeNull();
    expect(screen.queryByTestId('recheck-all-still-true')).toBeNull();
    expect(screen.getByTestId('recheck-pane-still-true')).toBeDisabled();
    const ask = within(note).getByRole('link', { name: 'Ask an agent for a branch' });
    ask.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(ask);
    expect(consumeQueuedAgentChatIntent()).toMatchObject({ mode: 'draft', prompt: expect.stringContaining('is on main, its default branch') });

    rerender(view(reading, 'en', boardFor(recheck, { hold: { reason: 'git', detail: 'merge in progress' } })));
    expect(screen.getByTestId('recheck-hold')).toHaveTextContent(/^This cannot be saved now\. \S/);
    expect(within(screen.getByTestId('recheck-hold')).queryByRole('link')).toBeNull();

    rerender(view(reading, 'en', boardFor(recheck)));
    expect(screen.queryByTestId('recheck-hold')).toBeNull();
    expect(screen.getByTestId('recheck-pane-still-true')).toBeEnabled();
  });

  it('says the commits behind the changes could not be read', () => {
    render(view({ recheck: sample, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(sample, { causesUnread: true })));
    expect(screen.getByTestId('recheck-causes-unread')).toHaveTextContent(en.changeBriefing.recheck.causesUnread);
  });

  const goneList = (reviewedOn?: string) => buildRecheck({
    locale: 'en', nodes, reviewRows: [],
    stalePaths: new Map(['capability:refund', 'capability:closure'].map((id) => [id, { path: `src/${id}.ts`, gone: true, ...(id === 'capability:closure' ? { reviewedOn } : {}) }])),
  });

  it('says files are missing, where it looked, and asks about the folder before anything else', () => {
    const recheck = goneList();
    const { rerender } = render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }));
    const section = screen.getByTestId('recheck-section');
    expect(within(section).getByRole('heading', { level: 2 })).toHaveTextContent('2 concepts point to files that are not there');
    expect(section).toHaveTextContent('Atlas looked in atlas-code, the Git repository that holds this map.');
    const question = screen.getByTestId('recheck-right-folder');
    expect(question.compareDocumentPosition(screen.getByTestId('recheck-tier-first')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    fireEvent.click(within(question).getByRole('button', { name: 'Open another folder' }));
    expect(onOpenFolder).toHaveBeenCalled();
    rerender(view({ recheck, availability: 'measured', reading: false, mapCheck: null, intact: 40 }));
    expect(screen.queryByTestId('recheck-right-folder')).not.toBeInTheDocument();
  });

  it('names the connected code folder it looked in, and does not doubt the open folder then', () => {
    const payments = { ...AROUND, root: '/work/payments', connected: true };
    const missing = { recheck: goneList(), availability: 'measured', reading: false, mapCheck: null } as const;
    const { rerender } = render(view({ ...missing, searched: [payments] }));
    const section = screen.getByTestId('recheck-section');
    expect(section).toHaveTextContent('Atlas looked in payments, the code folder connected to this project.');
    expect(screen.queryByTestId('recheck-right-folder')).not.toBeInTheDocument();
    rerender(view({ ...missing, searched: [AROUND, payments] }));
    expect(section).toHaveTextContent('Atlas looked in atlas-code and payments.');
  });

  it('says a connected code folder could not be read, not that nothing is due or that Git is missing', () => {
    const payments = { root: '/work/payments', connected: true, reached: false, cited: true };
    const nothing = { recheck: buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map() }), reading: false, mapCheck: null, unreached: [payments] };
    const onSeeMerged = vi.fn();
    const { rerender } = render(view({ ...nothing, availability: 'unreadable' }, 'en', undefined, onSeeMerged));
    const line = screen.getByTestId('recheck-code-unreached');
    expect(line).toHaveTextContent('Atlas could not read the connected code folder payments');
    expect(screen.queryByTestId('recheck-unmeasured')).not.toBeInTheDocument();
    fireEvent.click(within(line).getByRole('button', { name: 'Connect code folder' }));
    expect(onSeeMerged).toHaveBeenCalled();
    rerender(view({ ...nothing, availability: 'measured' }));
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
  });

  it('claims code changed only where every row says so', () => {
    const lede = () => screen.getByTestId('recheck-section').querySelector('header')!;
    const { rerender } = render(view({ recheck: sample, availability: 'measured', reading: false, mapCheck: null }));
    expect(lede()).not.toHaveTextContent('Their code changed');
    const mixed = buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map([['capability:refund', { path: 'src/a.ts', gone: true }], ['capability:closure', { path: 'src/b.ts', gone: false }]]) });
    rerender(view({ recheck: mixed, availability: 'measured', reading: false, mapCheck: null }));
    expect(lede()).toHaveTextContent('2 parts to look at again1 of them points to a file that is not there.');
    const moved = buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map([['capability:refund', { path: 'src/a.ts', gone: false }], ['capability:closure', { path: 'src/b.ts', gone: false }]]) });
    rerender(view({ recheck: moved, availability: 'measured', reading: false, mapCheck: null }));
    expect(lede()).toHaveTextContent('Their code changed after their documents were written.');
  });

  it('takes a check from the card, then says why the row stays and is still left, and offers Undo', () => {
    const recheck = goneList();
    const board = boardFor(recheck);
    const { rerender } = render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board));
    fireEvent.click(screen.getByRole('button', { name: 'Mark Account closure as still right' }));
    expect(board.check).toHaveBeenCalledWith(expect.objectContaining({ docSlug: 'capabilities/account-closure' }), 'Marked as still right. It stays listed until its file is found.');

    const after = goneList('2026-12-17');
    const undo = vi.fn();
    rerender(view({ recheck: after, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(after, { uncheckOf: () => undo })));
    expect(screen.getByTestId('recheck-section')).toHaveAttribute('data-recheck-total', '2');
    expect(screen.queryByTestId('recheck-progress')).not.toBeInTheDocument();
    expect(screen.getAllByTestId('recheck-row').map((row) => row.textContent)).toEqual([expect.stringContaining('Refund'), expect.stringContaining('checked Dec 17')]);
    fireEvent.click(within(screen.getAllByTestId('recheck-row')[1]).getByRole('button'));
    const checked = screen.getByTestId('recheck-checked');
    expect(checked).toHaveTextContent('Checked Dec 17. It stays listed until its file is found.');
    fireEvent.click(within(checked).getByRole('button', { name: 'Undo' }));
    expect(undo).toHaveBeenCalled();
  });

  it('says the code was not compared yet instead of claiming nothing changed', () => {
    render(view({ recheck: buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map() }), availability: 'no-paths', reading: false, mapCheck: null }, 'ko'));
    expect(screen.getByTestId('recheck-unmeasured')).toHaveTextContent('코드 파일이 적힌 개념이 아직 없어서 대조할 것이 없어요');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
  });

  it('says nothing is due only once the code was compared and the review read', () => {
    const none = buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map() });
    const { rerender } = render(view({ recheck: none, availability: 'measured', reading: true, mapCheck: null }));
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
    rerender(view({ recheck: none, availability: 'measured', reading: false, mapCheck: null }));
    expect(screen.getByTestId('recheck-empty')).toHaveTextContent('Nothing to review.');
  });

  it.each(['en', 'ko'] as const)('in %s, while the list is read says so, with no number, no all-clear and no word on checks', (locale) => {
    const copy = { en, ko }[locale];
    const none = buildRecheck({ locale: 'en', nodes: [], reviewRows: [], stalePaths: new Map() });
    const mapCheck = { found: { state: 'none' }, scheduleId: null } as const;
    const { rerender } = render(view({ recheck: none, availability: 'reading', unread: true, reading: true, mapCheck }, locale));
    const section = screen.getByTestId('recheck-section');
    expect(section).toHaveTextContent(`${copy.changeBriefing.recheck.title}${copy.changeBriefing.recheck.listReading}`);
    expect(section.textContent).not.toMatch(/\d/);
    expect(section).toHaveAttribute('aria-busy', 'true');
    expect(screen.queryByTestId('recheck-map-check')).not.toBeInTheDocument();
    rerender(view({ recheck: sample, availability: 'measured', reading: false, mapCheck }, locale, boardFor(sample, { ungrouped: true, readingCauses: true })));
    expect(screen.getByTestId('recheck-unread')).toBeInTheDocument();
    rerender(view({ recheck: none, availability: 'measured', reading: false, mapCheck }, locale));
    expect(screen.queryByTestId('recheck-unread')).not.toBeInTheDocument();
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent(copy.changeBriefing.recheck.checkNone);

    const wrapper = ({ children }: { children: ReactNode }) => <IntlProvider locale={locale} messages={copy}>{children}</IntlProvider>;
    const label = renderHook(({ unread }) => useRecheckTabLabel({ unread }, unread ? 0 : 66), { wrapper, initialProps: { unread: true } });
    expect(label.result.current).toBe(copy.changeBriefing.tabs.recheckUncounted);
    label.rerender({ unread: false });
    expect(label.result.current).toBe(`${copy.changeBriefing.tabs.recheckUncounted} · 66`);
  });

  const withCheck = (found: MapCheckRecheck, scheduleId: string | null = null, locale: 'en' | 'ko' = 'en') =>
    view({ recheck: buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map(), mapCheck: found }), availability: 'measured', reading: found.state === 'reading', mapCheck: { found, scheduleId } }, locale);
  const ready: Extract<MapCheckRecheck, { state: 'ready' }> = {
    state: 'ready', checkedAt: '2026-12-17T03:00:02.000Z', notDated: 0, partlyListed: false, tooMany: false, namesGone: [], areaBehind: [], newlyStale: new Set(),
  };

  it('lists what the last map check alone can find under its date, and names a new finding', () => {
    render(withCheck({ ...ready, notDated: 3, partlyListed: true, areaBehind: [{ conceptId: 'capabilities/refund', daysBehind: 19, isNew: false }],
      namesGone: [{ conceptId: 'capabilities/account-closure', isNew: true, files: [{ path: 'src/closure.ts', deletedAt: '2026-11-02T12:00:00Z', isNew: true }] }] }, 'nightly'));
    const check = screen.getByTestId('recheck-map-check');
    expect(check).toHaveTextContent(/From the check of Dec 17/);
    expect(within(check).getByTestId('recheck-map-check-next')).toHaveTextContent('Open Automations');
    expect(check).toHaveTextContent('3 concepts could not be compared in that check.');
    expect(check).toHaveTextContent('Some folders were not read in that check, so any concepts in them were not compared.');
    const [gone, behind] = within(check).getAllByTestId('recheck-row');
    expect(gone).toHaveTextContent('Its text names src/closure.ts, deleted on Nov 2, 2026');
    expect(gone).toHaveTextContent('New since the last check');
    expect(behind).toHaveTextContent('Its list of concepts changed 19 days after its description was last written');
    expect(behind).not.toHaveTextContent('New since the last check');
    expect(screen.getByTestId('recheck-section')).toHaveAttribute('data-recheck-total', '0');
  });

  it('names three files of a concept that names more, and says how many are left', () => {
    const files = ['a', 'b', 'c', 'd', 'e'].map((name) => ({ path: `src/${name}.ts`, deletedAt: null, isNew: name === 'e' }));
    render(withCheck({ ...ready, namesGone: [{ conceptId: 'capabilities/refund', isNew: true, files }] }));
    const row = screen.getByTestId('recheck-row');
    expect(within(row).getAllByRole('listitem').map((item) => item.textContent)).toEqual([
      'Its text names src/e.ts, which is gone', 'Its text names src/a.ts, which is gone', 'Its text names src/b.ts, which is gone', 'and 2 more files that are gone']);
  });

  it('offers the nightly check when none finished, and its own row once it is scheduled', () => {
    const { rerender } = render(withCheck({ state: 'none' }));
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent('No check has run in this folder yet');
    expect(screen.getByRole('link', { name: 'Schedule the nightly check' }).getAttribute('href')).toContain('start=map-check');
    rerender(withCheck({ state: 'none' }, 'nightly'));
    expect(screen.getByRole('link', { name: 'Open Automations' }).getAttribute('href')).toContain('round=nightly');
  });

  it('never says nothing is due while the last check is being read or could not be read', () => {
    const { rerender } = render(withCheck({ state: 'reading' }));
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent('Reading the last check…');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
    rerender(withCheck({ state: 'failed' }));
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent('could not be read');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
    rerender(withCheck({ state: 'newer' }));
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent("A newer Atlas wrote the last check's result");
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
  });

  it('draws six rows of a group, then the rest on one press', () => {
    const many = Array.from({ length: 9 }, (_, index) => ({ id: `capability:${index}`, title: `Concept ${index}`, kind: 'capability', projectIds: [], evidenceIds: [`capabilities/c${index}`] }));
    const recheck = buildRecheck({ locale: 'en', nodes: many as never, reviewRows: [], stalePaths: new Map(many.map((node) => [node.id, { path: 'src/a.ts', gone: false, commit: SHA, changedAt: '2026-12-16T10:00:00Z' }])) });
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(recheck, {}, new Map([[SHA, FEAT]]))));
    expect(screen.getAllByTestId('recheck-row')).toHaveLength(6);
    fireEvent.click(screen.getByRole('button', { name: 'Show 3 more' }));
    expect(screen.getAllByTestId('recheck-row')).toHaveLength(9);
  });

  const SHA = 'a'.repeat(40);
  const TIDY = 'b'.repeat(40);
  const TIDY_GROUP = `tidy:${TIDY}`;
  const FEAT: RecheckCauseInfo = { subject: 'Merge #4643: feat(vault): compute only what a save changed', committedAt: '2026-12-16T05:02:00Z' };
  const STYLE: RecheckCauseInfo = { subject: 'refactor(rust): write nested conditions as let chains', committedAt: '2026-12-14T05:02:00Z' };
  const stalePage = () => {
    const parts = ['parser', 'schema', 'relations'].map((name) => ({ id: `capability:${name}`, title: name, kind: 'capability', projectIds: [], evidenceIds: [`capabilities/${name}`] }));
    return buildRecheck({ locale: 'en', nodes: parts as never, reviewRows: [], stalePaths: new Map([
      ['capability:parser', { path: 'src-tauri/crates/vault-index/src/parse.rs', gone: false, commit: SHA, changedAt: '2026-12-16T05:02:00Z' }],
      ['capability:schema', { path: 'src-tauri/crates/vault-index/src/schema.rs', gone: false, commit: TIDY, changedAt: '2026-12-14T05:02:00Z' }],
      ['capability:relations', { path: 'src-tauri/crates/vault-index/src/relations.rs', gone: false, commit: TIDY, changedAt: '2026-12-14T05:02:00Z' }],
    ]) });
  };

  it.each([
    ['en', 'Vault index · changed 3 days ago · relations.rs', 'compute only what a save changed', 'write nested conditions as let chains'],
    ['ko', 'Vault index · 3일 전 바뀜 · relations.rs', 'compute only what a save changed', 'write nested conditions as let chains'],
  ] as const)('in %s, splits tidy-ups from a feature by the change behind them, with plain lines and titles without their type', (locale, line, first, tidy) => {
    const recheck = stalePage();
    const board = boardFor(recheck, {}, new Map([[SHA, FEAT], [TIDY, STYLE]]));
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, locale, board));
    const firstTier = screen.getByTestId('recheck-tier-first');
    expect(within(firstTier).getByTestId('recheck-row').textContent, 'the concept first, then its change').toMatch(new RegExp(`^parser${first}`));
    expect(within(firstTier).queryByTestId('recheck-all-still-true')).not.toBeInTheDocument();
    const tidyTier = screen.getByTestId('recheck-tier-tidy');
    expect(within(tidyTier).getByRole('button', { expanded: false }).textContent, 'its concepts first, then the change').toMatch(new RegExp(`^relations, schema${tidy}`));
    fireEvent.click(within(tidyTier).getByRole('button', { expanded: false }));
    expect(within(tidyTier).getAllByTestId('recheck-row')[0]).toHaveTextContent(line);
    expect(within(tidyTier).getByTestId('recheck-group-title').textContent).not.toMatch(/refactor|\(/);
    for (const row of screen.getAllByTestId('recheck-row')) expect(row.textContent).not.toMatch(/^src/);
  });

  it('settles one row from the pane and a tidy-up group from its header, and offers Undo where it was pressed', () => {
    const recheck = stalePage();
    const board = boardFor(recheck, {}, new Map([[SHA, FEAT], [TIDY, STYLE]]));
    const { rerender } = render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board));
    fireEvent.click(screen.getByTestId('recheck-pane-still-true'));
    expect(board.settle).toHaveBeenCalledWith('row:capability:parser', [expect.objectContaining({ name: 'parser' })], expect.objectContaining({ tier: 'first' }));
    fireEvent.click(screen.getByRole('button', { name: 'All 2 still right' }));
    expect(board.settle).toHaveBeenLastCalledWith(TIDY_GROUP, [expect.objectContaining({ name: 'relations' }), expect.objectContaining({ name: 'schema' })], expect.objectContaining({ tier: 'tidy', groupKey: TIDY_GROUP }));
    const press = { commit: 'c'.repeat(40), rows: [{ key: 'capability:schema', path: 'capabilities/schema.md' }, { key: 'capability:relations', path: 'capabilities/relations.md' }], names: ['schema', 'relations'], rewritten: ['relations'], diskDiffers: [], listed: [], scope: TIDY_GROUP, place: { groupKey: TIDY_GROUP, tier: 'tidy' as const, title: 'write nested conditions as let chains', meta: 'Restructuring · Dec 14' } };
    const settled = { ...board, triage: triageRecheck(recheck, new Map([[SHA, FEAT], [TIDY, STYLE]]), 'en', { behind: allTidied(recheck), hidden: standsOf(recheck, ['capability:schema', 'capability:relations']) }), settled: 2, presses: { 'press-1': press, 'press-2': { ...press, rewritten: [], rows: press.rows.slice(0, 1) } } };
    rerender(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', settled));
    expect(screen.getByTestId('recheck-progress')).toHaveTextContent('2 settled');
    expect(screen.getAllByTestId('recheck-settled').map((line) => within(line).getByRole('status').textContent)).toEqual(['Marked 2 as still right.', 'Marked 1 as still right.']);
    expect(screen.getByTestId('recheck-notice')).toHaveTextContent('relations changed while Atlas was committing');
    fireEvent.click(screen.getAllByTestId('recheck-undo')[1]);
    expect(board.undo).toHaveBeenCalledWith('press-2');
  });

  it('tells a part by the behaviour change under a later tidy-up, with the file that change touched', () => {
    const recheck = stalePage();
    const schema = recheck.groups[0].rows.find((row) => row.name === 'schema')!;
    const untidy = { commit: SHA, ...FEAT, path: 'src-tauri/crates/vault-index/src/tables.rs' };
    const triage = triageRecheck(recheck, new Map([[SHA, FEAT], [TIDY, STYLE]]), 'en', { behind: allTidied(recheck).set(rowStand(schema), { onlyTidied: false, untidy }) });
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(recheck, { triage })));
    const first = screen.getByTestId('recheck-tier-first');
    expect(within(first).getAllByTestId('recheck-group-title').map((title) => title.textContent)).toEqual(['compute only what a save changed']);
    fireEvent.click(within(first).getByRole('button', { name: /^schema/ }));
    expect(within(first).getByRole('button', { name: /^schema/ })).toHaveTextContent('tables.rs');
  });

  /** Ten changes of one concept each: seven are named, and the last three stand under Other changes. */
  const tenChanges = () => {
    const name = (at: number) => `part ${at}`;
    const commit = (at: number) => at.toString(16).padStart(40, '0');
    const parts = Array.from({ length: 10 }, (_, at) => ({ id: `capability:p${at}`, title: name(at), kind: 'capability', projectIds: [], evidenceIds: [`capabilities/p${at}`] }));
    const recheck = buildRecheck({ locale: 'en', nodes: parts as never, reviewRows: [], stalePaths: new Map(parts.map((part, at) => [part.id, { path: `src/p${at}.ts`, gone: false, commit: commit(at), changedAt: '2026-12-16T05:02:00Z' }])) });
    const causes = new Map(parts.map((_, at) => [commit(at), { subject: `fix: change ${at}`, committedAt: `2026-12-${20 - at}T05:02:00Z` }]));
    const board = (settled: readonly number[], extra: Partial<RecheckBoard> = {}) => boardFor(recheck, { triage: triageRecheck(recheck, causes, 'en', { hidden: standsOf(recheck, settled.map((at) => `capability:p${at}`)) }), ...extra });
    return { recheck, causes, page: (settled: readonly number[], extra?: Partial<RecheckBoard>) => view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board(settled, extra)) };
  };

  it('leaves a group settled whole where it was pressed, with its Undo, above the groups that follow', () => {
    const { recheck, causes, page } = tenChanges();
    const { rerender } = render(page([]));
    const place = { groupKey: `first:${'0'.repeat(40)}`, tier: 'first' as const, title: 'change 0', meta: '' };
    const presses = { 'press-1': { commit: 'c'.repeat(40), rows: [{ key: 'capability:p0', path: 'capabilities/p0.md' }], names: ['part 0'], rewritten: [], diskDiffers: [], listed: [], scope: 'row:capability:p0', place } };
    rerender(page([0], { presses, triage: triageRecheck(recheck, causes, 'en', { hidden: standsOf(recheck, ['capability:p0']), settledIn: new Map([[place.groupKey, 1]]) }) }));
    const settled = screen.getByTestId('recheck-settled');
    expect(settled).toHaveTextContent('part 0');
    expect(settled.compareDocumentPosition(screen.getByRole('button', { name: /^part 1/ }))).toBe(Node.DOCUMENT_POSITION_FOLLOWING);
  });

  it('names a document left as it was because it changed after the list was read', () => {
    const recheck = stalePage();
    const board = boardFor(recheck, { notices: { [TIDY_GROUP]: { kind: 'edited', keys: ['capability:schema'], unread: [] } } }, new Map([[SHA, FEAT], [TIDY, STYLE]]));
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board));
    fireEvent.click(within(screen.getByTestId('recheck-tier-tidy')).getAllByRole('button', { expanded: false })[0]);
    const schema = screen.getAllByTestId('recheck-row').find((row) => row.textContent?.startsWith('schema'))!;
    expect(schema).toHaveTextContent('This document changed after the list was read, so it was left as it is.');
  });

  it('names a document it could not read, on a closed group and without blaming Git', () => {
    const recheck = stalePage();
    const board = boardFor(recheck, { notices: { [TIDY_GROUP]: { kind: 'edited', keys: [], unread: ['schema'] } } }, new Map([[SHA, FEAT], [TIDY, STYLE]]));
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board));
    const tidy = screen.getByTestId('recheck-tier-tidy');
    expect(within(tidy).queryAllByTestId('recheck-row')).toHaveLength(0);
    expect(within(tidy).getByTestId('recheck-notice')).toHaveTextContent('Not marked: schema could not be read.');
  });

  it('names on a closed group, and past its sixth row, why some of its parts were left', () => {
    const { recheck, causes } = tenChanges();
    const shared = recheck.groups[0].rows.map((row, at) => (at === 0 ? row : { ...row, commit: TIDY }));
    const whole = { ...recheck, groups: [{ ...recheck.groups[0], rows: shared }] };
    const notices = { [TIDY_GROUP]: { kind: 'edited' as const, keys: ['capability:p1', 'capability:p8'], unread: [] }, 'row:capability:p2': { kind: 'code-moved' as const, name: 'part 2' }, 'row:capability:p9': { kind: 'code-moved' as const, name: 'part 9' } };
    render(view({ recheck: whole, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(whole, { notices }, new Map([...causes, [TIDY, STYLE]]))));
    const tidy = screen.getByTestId('recheck-tier-tidy');
    const said = (text: string) => [...tidy.querySelectorAll('p')].map((line) => line.textContent ?? '').filter((line) => line.includes(text));
    expect(said('This document changed after')).toEqual([expect.stringMatching(/^part 1, part 8: This document/)]);
    expect(said('the code of')).toEqual([expect.stringContaining('the code of part 2, part 9 changed')]);
    fireEvent.click(within(tidy).getAllByRole('button', { expanded: false })[0]);
    expect(said('This document changed after')).toEqual([expect.stringMatching(/^part 8: This document/), expect.stringMatching(/^This document/)]);
    expect(said('the code of')).toEqual([expect.stringContaining('the code of part 9 changed'), expect.stringContaining('the code of part 2 changed')]);
    fireEvent.click(within(tidy).getByRole('button', { name: /more/i }));
    expect(said('This document changed after')).toEqual([expect.stringMatching(/^This document/), expect.stringMatching(/^This document/)]);
  });

  it('names a document saved while it was committed, and points to Undo only where Undo works', () => {
    const recheck = stalePage();
    const press = { commit: 'c'.repeat(40), rows: [{ key: 'capability:schema', path: 'capabilities/schema.md' }], names: ['relations', 'schema'], rewritten: ['relations'], diskDiffers: ['schema'], listed: [], scope: TIDY_GROUP, place: { groupKey: TIDY_GROUP, tier: 'tidy' as const, title: 'let chains', meta: '' } };
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(recheck, { presses: { 'press-1': press } }, new Map([[SHA, FEAT], [TIDY, STYLE]]))));
    const said = screen.getAllByTestId('recheck-notice').map((line) => line.textContent);
    expect(said).toEqual([expect.stringContaining('relations changed while Atlas was committing'), expect.stringContaining('schema changed while Git was committing')]);
    expect(said[0]).toContain('Undo takes that text back as well');
    expect(said[1]).not.toContain('Undo');
  });

  it('says what is missing when Git can make neither the mark nor its Undo', () => {
    const recheck = stalePage();
    const hold = { reason: 'git' as const, detail: 'no name or email for commits' };
    const place = { groupKey: TIDY_GROUP, tier: 'tidy' as const, title: 'let chains', meta: '' };
    const press = { commit: 'c'.repeat(40), rows: [{ key: 'capability:schema', path: 'capabilities/schema.md' }], names: ['schema'], rewritten: [], diskDiffers: [], listed: [], scope: 'row:capability:schema', place };
    const notices = { 'press-1': { kind: 'undo-held' as const, ...hold }, [TIDY_GROUP]: { kind: 'held' as const, ...hold } };
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(recheck, { presses: { 'press-1': press }, notices }, new Map([[SHA, FEAT], [TIDY, STYLE]]))));
    const said = screen.getAllByTestId('recheck-notice').map((line) => line.textContent);
    const missing = 'Git has no name or email for your commits here';
    expect(said.sort()).toEqual([expect.stringContaining(`Not marked. ${missing}`), expect.stringContaining(`Not undone. ${missing}`)]);
  });

  it('offers no Still true on a row until Git has said what is behind it', () => {
    const recheck = stalePage();
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(recheck, { awaiting: new Set(['capability:parser']) }, new Map([[SHA, FEAT], [TIDY, STYLE]]))));
    expect(screen.getByTestId('recheck-pane-still-true')).toBeDisabled();
    expect(screen.getAllByTestId('recheck-still-true')[0]).toBeDisabled();
  });

  it('does not say Git refused a commit when the press stopped before one', () => {
    const recheck = stalePage();
    const board = boardFor(recheck, { notices: { [TIDY_GROUP]: { kind: 'failed', detail: 'no Git repository' } } }, new Map([[SHA, FEAT], [TIDY, STYLE]]));
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board));
    expect(screen.getByTestId('recheck-notice')).toHaveTextContent('Not marked (no Git repository).');
    expect(screen.getByTestId('recheck-notice')).not.toHaveTextContent('refused');
  });

  const paneName = () => within(screen.getByTestId('recheck-pane')).getByRole('heading').textContent;

  describe('the lines behind a row', () => {
    const commits = (count: number) => Array.from({ length: count }, (_, at) => ({ commit: String(at).padStart(40, '0'), subject: `fix: step ${at}`, committedAt: '2026-12-16T05:02:00Z', breaking: false, reverts: false }));
    const changed = (extra: Partial<RowChanges> = {}): RowChanges => ({ commits: commits(7), areCommitsRead: true, files: [{ path: 'src/refund.ts', earlierNames: [] }], areFilesRead: true, comparedFrom: 'a'.repeat(40), source: null, key: 'k', ...extra });
    const diff = (path: string, extra: object = {}) => ({ commit: 'a'.repeat(40), path, refused: false, diff: `@@ -1,2 +1,2 @@\n keep\n-old ${path}\n+new ${path}\n`, lines: 4, cut: false, ...extra });
    const moved = buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map(['refund', 'closure'].map((id) => [`capability:${id}`, { path: `src/${id}.ts`, gone: false, commit: 'a'.repeat(40), changedAt: '2026-12-15T05:02:00Z' }])) });
    const show = (changes: RowChanges, extra: Partial<RecheckBoard> = {}) => {
      const board = boardFor(moved, { triage: triageRecheck(moved, new Map([['a'.repeat(40), { subject: 'feat: a', committedAt: '2026-12-16T05:02:00Z' }]]), 'en', {}), changesOf: () => changes, ...extra });
      return { board, ...render(view({ recheck: moved, availability: 'measured', reading: false, mapCheck: null }, 'en', board)) };
    };
    const row = (name: RegExp) => screen.getByRole('button', { name });

    it('stand open under the chosen row: every commit since the last check, then the lines', () => {
      git.read.mockReturnValue({ lines: [diff('src/refund.ts')], isRead: true });
      show(changed({ files: [{ path: 'src/refund.ts', earlierNames: ['lib/refund.ts'] }] }));
      const [body, ...others] = screen.getAllByTestId('recheck-changes');
      expect(others).toEqual([]);
      expect(body).toHaveTextContent('7 commits since the last check');
      expect(within(body).getAllByTestId('recheck-commit')).toHaveLength(5);
      fireEvent.click(within(body).getByRole('button', { name: 'Show 2 more commits' }));
      expect(within(body).getAllByTestId('recheck-commit')).toHaveLength(7);
      expect(within(body).getByTestId('recheck-cited-as')).toHaveTextContent('The document still says lib/refund.ts.');
      expect(within(body).getByTestId('recheck-lines')).toHaveTextContent('old src/refund.ts');
      expect(within(body).getByText(/1 lines? added, 1 (?:lines? )?removed/)).toBeInTheDocument();
    });

    it('stay open when another row is chosen, and close on a second press of the chosen one', () => {
      git.read.mockReturnValue({ lines: [diff('src/refund.ts')], isRead: true });
      show(changed());
      expect(row(/^Account closure/)).toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(row(/^Refund/));
      expect(row(/^Account closure/)).toHaveAttribute('aria-expanded', 'true');
      expect(row(/^Refund/)).toHaveAttribute('aria-expanded', 'true');
      expect(screen.getByTestId('recheck-pane')).toHaveTextContent('Refund');
      fireEvent.click(row(/^Account closure/));
      expect(row(/^Account closure/), 'choosing an open row leaves it open').toHaveAttribute('aria-expanded', 'true');
      fireEvent.click(row(/^Account closure/));
      expect(row(/^Account closure/)).toHaveAttribute('aria-expanded', 'false');
      expect(row(/^Refund/)).toHaveAttribute('aria-expanded', 'true');
    });

    it('take no press while they are read, and one once Git could not say', () => {
      git.read.mockReturnValue({ lines: null, isRead: false });
      const first = show(changed());
      expect(screen.getByText('Reading the lines changed since the last check…')).toBeInTheDocument();
      expect(screen.getByTestId('recheck-pane-still-true')).toBeDisabled();
      expect(screen.getAllByTestId('recheck-still-true'), 'a row nobody opened offers no press').toHaveLength(1);
      expect(screen.getByTestId('recheck-still-true')).toBeDisabled();
      first.unmount();
      git.read.mockReturnValue({ lines: null, isRead: true });
      show(changed({ commits: null }));
      expect(screen.getByText('The commits since the last check could not be read.')).toBeInTheDocument();
      expect(screen.getByTestId('recheck-pane-still-true')).toBeEnabled();
      fireEvent.click(screen.getByRole('button', { name: 'Retry diff' }));
      expect(git.look).toHaveBeenCalled();
    });

    it('open one file of several, and say of each why it shows no line', () => {
      const names = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `src/${name}.ts`);
      git.read.mockReturnValue({ isRead: true, lines: [
        diff(names[0]!, { cut: true }), diff(names[1]!, { refused: true, diff: null }), diff(names[2]!, { diff: '' }),
        diff(names[3]!, { diff: 'Binary files a/x and b/x differ\n' }), diff(names[4]!), diff(names[5]!),
      ] });
      show(changed({ files: names.map((path) => ({ path, earlierNames: [] })) }));
      const body = screen.getByTestId('recheck-changes');
      const file = (at: number) => within(body).getByRole('button', { name: new RegExp(`^${names[at]}`) });
      expect(body).toHaveTextContent('6 changed files');
      expect(file(0)).toHaveAttribute('aria-expanded', 'true');
      expect(file(0), 'a cut diff has no true count').not.toHaveTextContent('+1');
      expect(file(4)).toHaveTextContent('+1');
      expect(body).toHaveTextContent('only its first 3 lines are shown');
      for (const at of [1, 2, 3]) fireEvent.click(file(at));
      for (const said of [en.changeBriefing.patchWithheld, en.changeBriefing.recheck.linesSame, en.changeBriefing.patchBinary]) expect(body).toHaveTextContent(said);
      fireEvent.click(within(body).getByRole('button', { name: /1 more/ }));
      expect(file(5)).toBeInTheDocument();
    });
  });

  it('moves on to the row that followed the settled one, opens its group and brings it in sight', () => {
    const { page } = tenChanges();
    intoView.mockClear();
    const { rerender } = render(page([]));
    fireEvent.click(screen.getByRole('button', { name: /^part 4/ }));
    expect(paneName()).toBe('part 4');
    expect(intoView).not.toHaveBeenCalled();
    rerender(page([4]));
    expect(paneName()).toBe('part 5');
    const row = screen.getByRole('button', { name: /^part 5/ });
    expect(row).toHaveAttribute('aria-pressed', 'true');
    expect(intoView).toHaveBeenCalledTimes(1);
    expect(intoView.mock.contexts[0]).toContainElement(row);
    expect(row).toHaveFocus();
    rerender(page([4, 5]));
    expect(paneName()).toBe('part 6');
    rerender(page([4, 5, 6]));
    rerender(page([4, 5, 6, 7, 8, 9]));
    expect(paneName()).toBe('part 3');
  });

  it('takes no press in the pane while the list under it is still moving', () => {
    const { page } = tenChanges();
    render(page([4], { steady: false }));
    expect(screen.getByTestId('recheck-pane-still-true')).toBeDisabled();
  });

  it('says all is settled without claiming the map is right, and offers what was merged', () => {
    const recheck = stalePage();
    const onSeeMerged = vi.fn();
    const board = boardFor(recheck, { settled: 3 });
    board.triage = triageRecheck(recheck, new Map(), 'en', { hidden: everyStand(recheck) });
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board, onSeeMerged));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('All settled. No document is older than the code it cites.');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
    expect(screen.getByTestId('recheck-progress')).toHaveTextContent('3 settled');
    fireEvent.click(screen.getByRole('button', { name: 'See what was merged' }));
    expect(onSeeMerged).toHaveBeenCalled();
  });
});
