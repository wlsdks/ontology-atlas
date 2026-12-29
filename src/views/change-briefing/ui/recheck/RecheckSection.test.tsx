import { act, cleanup, fireEvent, render, renderHook, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { waitFor } from '@/tests/helpers/wait-for';
import { IntlProvider } from 'use-intl';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import en from '../../../../../messages/en.json';
import ko from '../../../../../messages/ko.json';

vi.mock('@/shared/ui/routing/link', () => ({
  Link: ({ to, search, children, ...rest }: { to: string; search?: Record<string, string>; children: ReactNode }) => <a href={`${to}?${new URLSearchParams(search)}`} {...rest}>{children}</a>,
}));
vi.mock('@tanstack/react-router', async (actual) => ({ ...(await actual<object>()), useNavigate: () => vi.fn() }));
vi.mock('../../model/use-read-beside', () => ({ useReadBeside: () => ({ doc: null, open: vi.fn(), leave: vi.fn() }) }));
import { LocalVaultProvider } from '@/entities/vault-session';
import { consumeQueuedAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { ownDraftKey } from '@/features/question-answer';
import { workRuns } from '@/features/work-run';
import type { MapCheckRecheck } from '@/features/library-rounds';
import type { MapEvidenceAvailability } from '@/features/vault-ontology';
import type { CodeSource } from '@/shared/lib/open-vault/evidence-protocol';
import { buildRecheck, type Recheck } from '../../model/recheck';
import { rowKey, rowStand, triageRecheck, type ChangesBehind, type RecheckCauseInfo } from '../../model/recheck-triage';
import type { RecheckBoard } from '../../model/use-recheck-board';
import type { RecheckReading } from '../../model/use-recheck';
import type { RowChanges } from '../../model/recheck-changes';
import type { CitedCode, CitedPlace } from '@/shared/contract/document-recheck';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import type { CitedByDocument } from '../../model/review-queue';
import { useReviewQueue } from '../../model/use-review-queue';
import { useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { RecheckSection } from './RecheckSection';

const git = vi.hoisted(() => ({ read: vi.fn(), look: vi.fn() }));
const cited = vi.hoisted(() => ({ counts: vi.fn(), lines: vi.fn() }));
vi.mock('../../model/use-cited-code', () => ({ useCitedCounts: () => ({ cited: cited.counts(), isRead: true }), useCitedLines: (row: { docSlug: string } | null) => cited.lines(row) }));
vi.mock('../../model/use-recheck-lines', () => ({ useRecheckLines: (changes: unknown) => (changes === null ? { lines: null, isRead: true } : git.read(changes)) }));
vi.mock('@/shared/lib/open-vault/git-look', async (actual) => ({ ...(await actual<object>()), lookAtGitAgain: git.look }));
const folder = vi.hoisted(() => ({ isShown: true }));
const chat = vi.hoisted(() => ({ send: vi.fn(async () => 'sent'), undo: vi.fn(), show: vi.fn(), turns: new Map<string, object>() }));
vi.mock('@/widgets/agent-talk-panel', async (actual) => ({
  ...(await actual<object>()),
  answerTurns: { read: () => chat.turns, subscribe: () => () => undefined, send: chat.send, undo: chat.undo, showConversation: chat.show, stop: vi.fn(), cancel: vi.fn(), forget: vi.fn() },
  useFolderAgents: () => 'free',
  useLeftCommand: () => null,
  useShownTurn: () => undefined,
  useUnverifiedConversation: () => ({ route: 'agent', runtime: { label: 'Claude Code' }, dockProps: { keepKey: 'dock' } }),
}));
const identity = vi.hoisted(() => ({ read: vi.fn(), set: vi.fn() }));
vi.mock('@/shared/lib/git/repository/identity', () => ({ gitIdentity: identity.read, gitIdentitySet: identity.set, gitIdentityUndo: vi.fn() }));
vi.mock('@/features/vault-ontology', async (actual) => ({ ...(await actual<object>()), useOpenFolderRoot: () => '/vault', useIsFolderShown: () => folder.isShown }));
import { useRecheckTabLabel } from './recheck-copy';

const nodes = [
  { id: 'capability:refund', title: 'Refund', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/refund'] },
  { id: 'capability:closure', title: 'Account closure', kind: 'capability', projectIds: [], evidenceIds: ['capabilities/account-closure'] },
] as never;
const sample = buildRecheck({
  locale: 'en',
  nodes,
  reviewRows: [
    { slug: 'capabilities/account-closure', title: 'Account closure', reason: 'changed-since-review', reviewedBy: 'dana' },
    { slug: 'capabilities/refund', title: 'Refund', reason: 'changed-since-review', reviewedBy: 'dana' },
  ],
  stalePaths: new Map(),
});

/** The stands of the rows of these parts. */
const standsOf = (recheck: Recheck, keys: readonly string[]) => new Set(recheck.groups.flatMap((group) => group.rows).filter((row) => keys.includes(rowKey(row))).map(rowStand));

const everyStand = (recheck: Recheck) => new Set(recheck.groups.flatMap((group) => group.rows).map(rowStand));

const allTidied = (recheck: Recheck) => new Map<string, ChangesBehind>([...everyStand(recheck)].map((stand) => [stand, { onlyTidied: true, untidy: null }]));

const NOW = new Date('2026-12-17T09:00:00Z');

function boardFor(recheck: Recheck, extra: Partial<RecheckBoard> = {}, causes: ReadonlyMap<string, RecheckCauseInfo> = new Map()): RecheckBoard {
  return { triage: triageRecheck(recheck, causes, 'en', { behind: allTidied(recheck) }), settled: 0, readingCauses: false, ungrouped: false, causesUnread: false, check: vi.fn(), uncheckOf: () => null, checking: false, steady: true, areaOf: () => 'Vault index', changesOf: () => null, presses: {}, notices: {}, busy: new Set(), awaiting: new Set(), uncommitted: new Set(), canWrite: true, hold: null, settle: vi.fn(), undo: vi.fn(), ...extra };
}

const AROUND = { root: '/work/atlas-code', connected: false, reached: true, cited: true };
const untoldIn = (source: CodeSource, count: number): RecheckReading['untold'] => new Map(Array.from({ length: count }, (_, at) => [`capability:untold-${at}`, source]));
const onOpenFolder = vi.fn();
function Reviewed(props: { reading: RecheckReading; board: RecheckBoard; onSeeMerged: () => void }) {
  const queue = useReviewQueue(props.board, !props.reading.reading && !props.board.readingCauses);
  const list = useFoldedList(true, '[data-review-row]');
  return <RecheckSection {...props} queue={queue} list={list} listId="review-questions" onOpenFolder={onOpenFolder} />;
}
const view = (reading: Omit<RecheckReading, 'intact' | 'searched' | 'unreached' | 'untold' | 'unread'> & Partial<RecheckReading>, locale: 'en' | 'ko' = 'en', board: RecheckBoard = boardFor(reading.recheck), onSeeMerged = vi.fn()) => (
  <IntlProvider locale={locale} messages={locale === 'ko' ? ko : en} now={NOW} timeZone="UTC">
    <LocalVaultProvider>
      <Reviewed reading={{ unread: false, intact: 0, searched: [AROUND], unreached: [], untold: new Map(), ...reading }} board={board} onSeeMerged={onSeeMerged} />
    </LocalVaultProvider>
  </IntlProvider>
);

const place = (more: Partial<CitedPlace> = {}): CitedPlace => ({ path: 'src/a.ts', start: 1, end: 10, pathNow: 'src/a.ts', changed: 0, added: 0, patch: null, removedBy: null, refused: false, ...more });
const code = (document: string, places: CitedPlace[], says: string | null = null): CitedCode => ({ document: `${document}.md`, says, comparedAt: '2026-12-10T05:02:00Z', places });
const asked = () => screen.getByTestId('review-asked').textContent;
const press = (key: string) => fireEvent.keyDown(screen.getByRole('listbox', { name: 'To review' }), { key });
/** The marked row, as a screen reader counts it. */
const chosen = () => {
  const row = screen.getByRole('option', { selected: true });
  return `${row.dataset.reviewRow} ${row.getAttribute('aria-posinset')}/${row.getAttribute('aria-setsize')}`;
};
const still = () => screen.getByTestId('review-still-right');

beforeEach(() => {
  clearArrivalMemory();
  vi.clearAllMocks();
  chat.turns = new Map();
  folder.isShown = true;
  const none: CitedByDocument = new Map();
  cited.counts.mockReturnValue(none);
  cited.lines.mockReturnValue({ code: null, isRead: true, isUnread: false });
  git.read.mockReturnValue({ lines: null, isRead: true });
});

const pressOn = (key: string, name: string, more = {}) => ({ commit: 'c'.repeat(40), rows: [{ key, path: `${name}.md` }], names: [name], rewritten: [], diskDiffers: [], listed: [], scope: `row:${key}`, place: { groupKey: 'other', tier: 'first' as const, title: '', meta: '' }, ...more });

describe('Review', () => {
  it('asks nothing about a decision kept for a person: Needs you does', () => {
    const kept = buildRecheck({ locale: 'en', nodes, reviewRows: [{ slug: 'capabilities/account-closure', title: 'Account closure', reason: 'raised', note: 'How long do records stay?' }], stalePaths: new Map() });
    render(view({ recheck: kept, availability: 'measured', reading: false, mapCheck: null }));
    expect(screen.getByTestId('recheck-section')).toHaveAttribute('data-recheck-total', '0');
    expect(screen.queryByTestId('review-question')).toBeNull();
  });

  it('lists what waits, each with why, and goes from the list into the question', () => {
    render(view({ recheck: sample, availability: 'no-paths', reading: false, mapCheck: { found: { state: 'none' }, scheduleId: null } }));
    expect(screen.getAllByRole('option').map((row) => row.textContent)).toEqual(['Account closureVault indexChanged after it was checked', 'RefundVault indexChanged after it was checked']);
    expect(screen.queryByTestId('review-heap'), 'one kind needs no title').toBeNull();
    press('ArrowUp');
    expect(chosen(), 'the list ends where it ends').toBe('capability:closure 1/2');
    press('End');
    expect(chosen()).toBe('capability:refund 2/2');
    press('Enter');
    expect(screen.getByTestId('review-asked')).toHaveFocus();
    const foot = screen.getByTestId('review-foot');
    expect(within(foot).getByTestId('recheck-unmeasured')).toHaveTextContent(en.changeBriefing.recheck.unmeasured);
    expect(within(foot).getByRole('link', { name: 'Schedule the nightly check' }).getAttribute('href')).toContain('start=map-check');
  });

  it('keeps the last Undo beside the next question', () => {
    const undo = vi.fn();
    render(view({ recheck: sample, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(sample, { presses: { 'press-1': pressOn('capability:x', 'relations') }, undo })));
    fireEvent.click(screen.getByTestId('recheck-undo'));
    expect(undo).toHaveBeenCalledWith('press-1');
  });

  it('marks a changed document from here, and says what is written', () => {
    const board = boardFor(sample);
    render(view({ recheck: sample, availability: 'measured', reading: false, mapCheck: null }, 'en', board));
    press('ArrowDown');
    expect(asked()).toBe('“Refund” changed after it was checked. Is it right as it is now?');
    expect(screen.getByTestId('review-question')).toHaveTextContent('It does not commit.');
    fireEvent.click(still());
    expect(board.check).toHaveBeenCalledWith(expect.objectContaining({ docSlug: 'capabilities/refund' }), undefined);
    expect(screen.queryByTestId('review-code'), 'its code did not move').toBeNull();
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
    expect(section).toHaveTextContent('2 concepts point to files that are not there');
    expect(section).toHaveTextContent('Atlas looked in atlas-code, the Git repository that holds this map.');
    const question = screen.getByTestId('recheck-right-folder');
    expect(question.compareDocumentPosition(screen.getByTestId('review-question')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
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
    const nothing = { recheck: buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map() }), reading: false, mapCheck: null, unreached: [payments], untold: untoldIn(payments, 1) };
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

  it('says in a shallow clone what cannot be told and how to bring the rest, and claims nothing of it', () => {
    const untold = untoldIn(AROUND, 65);
    const none = { recheck: buildRecheck({ locale: 'en', nodes, reviewRows: [], stalePaths: new Map() }), availability: 'measured', reading: false, mapCheck: null, untold } as const;
    const { rerender } = render(view(none));
    const note = screen.getByTestId('history-cut');
    expect(note).toHaveTextContent('This computer holds only part of the Git history of atlas-code. For 65 concepts, Atlas cannot tell whether the code changed after the document was written.');
    expect(note).toHaveTextContent('git fetch --unshallow');
    expect(screen.queryByTestId('recheck-empty')).not.toBeInTheDocument();
    rerender(view(none, 'en', boardFor(none.recheck, { settled: 2 })));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent(/^2 settled$/);
    // What the history does hold is still asked.
    rerender(view({ ...none, recheck: sample }));
    expect(screen.getByTestId('history-cut')).toBeInTheDocument();
    expect(screen.getByTestId('review-question')).toBeInTheDocument();
  });

  it('takes a check for a file that is gone, then says why the question stays, and offers Undo', () => {
    const recheck = goneList();
    const board = boardFor(recheck);
    const reading = { availability: 'measured', reading: false, mapCheck: null } as const;
    const { rerender } = render(view({ ...reading, recheck }, 'en', board));
    expect(asked()).toBe('Is the description of “Account closure” still right for the code today?');
    expect(screen.getByTestId('review-evidence')).toHaveTextContent('The file the document points to was deleted');
    expect(still()).toHaveTextContent('Right without the file');
    fireEvent.click(still());
    expect(board.check).toHaveBeenCalledWith(expect.objectContaining({ docSlug: 'capabilities/account-closure' }), 'Marked as still right. It stays listed until its file is found.');

    const after = goneList('2026-12-17');
    const undo = vi.fn();
    rerender(view({ ...reading, recheck: after }, 'en', boardFor(after, { uncheckOf: () => undo })));
    expect(screen.getByTestId('recheck-section')).toHaveAttribute('data-recheck-total', '2');
    expect(asked(), 'it is answered, so the next one is asked').not.toContain('“Account closure”');
    press('ArrowDown');
    expect(asked(), 'it stays listed, last').toContain('“Account closure”');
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
    const uncounted = copy.changeBriefing.tabs.recheckUncounted;
    const known = { unread: false, availability: 'measured' as MapEvidenceAvailability, untold: untoldIn(AROUND, 0) };
    const label = renderHook(({ reading, total }) => useRecheckTabLabel(reading, total), { wrapper, initialProps: { reading: { ...known, unread: true }, total: 0 } });
    expect(label.result.current).toBe(uncounted);
    label.rerender({ reading: known, total: 66 });
    expect(label.result.current).toBe(`${uncounted} · 66`);
    label.rerender({ reading: known, total: 0 });
    expect(label.result.current).toBe(`${uncounted} · 0`);
    // A 0 is a claim about every concept, and these were not all judged.
    for (const partly of [{ untold: untoldIn(AROUND, 1) }, { untold: untoldIn({ ...AROUND, reached: false }, 1) }, { availability: 'unreadable' as const }]) {
      label.rerender({ reading: { ...known, ...partly }, total: 0 });
      expect(label.result.current).toBe(uncounted);
      label.rerender({ reading: { ...known, ...partly }, total: 3 });
      expect(label.result.current).toBe(`${uncounted} · 3`);
    }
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
    expect(screen.getByTestId('recheck-map-check')).toHaveTextContent('None has finished in this folder yet');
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

  const SHA = 'a'.repeat(40);
  const TIDY = 'b'.repeat(40);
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

  /** `count` concepts whose code changed, `p0` first, without those already answered. */
  const parts = (count: number) => {
    const recheck = buildRecheck({ locale: 'en', reviewRows: [],
      nodes: Array.from({ length: count }, (_, at) => ({ id: `capability:p${at}`, title: `part ${at}`, kind: 'capability', projectIds: [], evidenceIds: [`capabilities/p${at}`] })) as never,
      stalePaths: new Map(Array.from({ length: count }, (_, at) => [`capability:p${at}`, { path: `src/p${at}.ts`, gone: false, commit: SHA, changedAt: '2026-12-16T05:02:00Z' }])) });
    const page = (answered: number[], extra: Partial<RecheckBoard> = {}) => view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', boardFor(recheck, {
      triage: triageRecheck(recheck, new Map([[SHA, FEAT]]), 'en', { hidden: standsOf(recheck, answered.map((at) => `capability:p${at}`)) }), ...extra,
    }));
    return { recheck, page };
  };

  it('lets a person who cannot tell go on without an answer, and says so only where a question is left', () => {
    const { page } = parts(2);
    const settle = vi.fn();
    const { rerender } = render(page([], { settle }));
    fireEvent.click(screen.getByTestId('review-skip'));
    expect(asked()).toContain('“part 1”');
    expect(settle).not.toHaveBeenCalled();
    rerender(page([1], { settle }));
    expect(screen.queryByTestId('review-skip')).toBeNull();
  });

  it('says in the place of both answers that the example cannot be changed, and still goes on', () => {
    const { page } = parts(2);
    render(page([], { canWrite: false }));
    expect(screen.getByTestId('review-read-only')).toHaveTextContent('The example is read only, so an answer cannot be saved.');
    expect(screen.queryByTestId('review-wrong')).toBeNull();
    fireEvent.click(screen.getByTestId('review-skip'));
    expect(asked()).toContain('“part 1”');
  });

  it('says before any press that a document holds uncommitted edits, and opens it in Git instead', () => {
    const { page } = parts(1);
    render(page([], { uncommitted: new Set(['capabilities/p0']) }));
    expect(screen.getByTestId('recheck-uncommitted')).toHaveTextContent('This document has edits that are not committed.');
    expect(screen.queryByTestId('review-still-right')).toBeNull();
    expect(screen.getByRole('link', { name: 'See the document of part 0 in Git' }).getAttribute('href')).toMatch(/git\/\?document=capabilities%2Fp0/);
  });

  it('goes on to the question that followed the answered one, and an Undo brings the answered one back', () => {
    const { page } = parts(5);
    const undo = vi.fn();
    const { rerender } = render(page([]));
    press('ArrowDown');
    expect([asked(), chosen()]).toEqual([expect.stringContaining('“part 1”'), 'capability:p1 2/5']);
    const after = { presses: { 'press-1': pressOn('capability:p1', 'part 1') }, undo };
    rerender(page([1], after));
    expect([asked(), chosen()]).toEqual([expect.stringContaining('“part 2”'), 'capability:p2 2/4']);
    expect(screen.getByTestId('recheck-settled')).toHaveTextContent('Marked “part 1” as still right and committed it.');
    fireEvent.click(screen.getByTestId('recheck-undo'));
    expect(undo).toHaveBeenCalledWith('press-1');
    expect(asked(), 'until it is back, the one on screen stays').toContain('“part 2”');
    rerender(page([], { undo }));
    expect(asked()).toContain('“part 1”');
  });

  it('stands on the same question when the person comes back from its document', () => {
    const { page } = parts(4);
    const first = render(page([]));
    press('End');
    expect(asked()).toContain('“part 3”');
    expect(screen.getByRole('link', { name: 'Open the document of part 3' }).getAttribute('href')).toContain('via=review');
    first.unmount();
    render(page([]));
    expect(asked()).toContain('“part 3”');
  });

  it('takes no answer while the questions are still moving or Git is being asked, and keeps the keyboard on the button', () => {
    const { recheck, page } = parts(2);
    const settle = vi.fn();
    const { rerender } = render(page([], { settle, steady: false }));
    still().focus();
    fireEvent.click(still());
    rerender(page([], { settle, awaiting: new Set(['capability:p0']) }));
    fireEvent.click(still());
    expect(settle).not.toHaveBeenCalled();
    expect(still()).toHaveFocus();
    rerender(page([], { settle }));
    fireEvent.click(still());
    expect(settle).toHaveBeenCalledWith('row:capability:p0', [recheck.groups[0]!.rows.find((row) => row.name === 'part 0')], expect.objectContaining({ tier: 'first' }));
  });

  describe('without a name for the commit', () => {
    const NAMELESS = { reason: 'git' as const, detail: 'no name or email for commits' };
    const nobody = { name: null, email: null, source: null, sourceName: null, draw: true, setTwice: false, mayBeUnsigned: false, settingsElsewhere: null };
    const fill = () => {
      fireEvent.change(screen.getByTestId('git-name-name'), { target: { value: 'Dana' } });
      fireEvent.change(screen.getByTestId('git-name-email'), { target: { value: 'dana@example.com' } });
      fireEvent.click(screen.getByTestId('git-name-set'));
    };
    beforeEach(() => {
      identity.read.mockResolvedValue(nobody);
      identity.set.mockResolvedValue({ state: 'set', undo: 1, identity: { ...nobody, name: 'Dana', email: 'dana@example.com', source: 'repository' } });
      git.look.mockClear();
    });

    it('asks for it under the answer that needs it, and gives that answer once it is set', async () => {
      const { page, recheck } = parts(2);
      const settle = vi.fn();
      render(page([], { hold: NAMELESS, settle }));
      expect(screen.getByTestId('review-question')).not.toHaveTextContent('git config');
      expect(screen.queryByTestId('git-name-fields')).toBeNull();
      fireEvent.click(still());
      await waitFor(() => expect(screen.getByTestId('git-name-name')).toHaveFocus());
      expect(settle, 'nothing is written before there is a name').not.toHaveBeenCalled();
      const question = asked();
      fill();
      await waitFor(() => expect(settle).toHaveBeenCalledTimes(1));
      expect(identity.set).toHaveBeenCalledWith('/vault', { name: 'Dana', email: 'dana@example.com' });
      expect(settle).toHaveBeenCalledWith('row:capability:p0', [recheck.groups[0]!.rows.find((row) => row.name === 'part 0')], expect.objectContaining({ tier: 'first' }));
      expect(git.look, 'Git is asked again whether it still refuses').toHaveBeenCalled();
      expect(asked()).toBe(question);
    });

    it('gives no answer when the name could not be set, and says why there', async () => {
      identity.set.mockResolvedValue({ state: 'elsewhere', file: '/etc/shared.config', why: 'outside' });
      const { page } = parts(1);
      const settle = vi.fn();
      render(page([], { hold: NAMELESS, settle }));
      fireEvent.click(still());
      await screen.findByTestId('git-name-name');
      fill();
      expect(await screen.findByText(/Nothing was written.*shared\.config/)).toBeInTheDocument();
      expect(settle).not.toHaveBeenCalled();
    });

    it('opens the fields for a press Git refused only then, in place of a word about it, and closes them with the question', async () => {
      const { page } = parts(2);
      const held = { hold: NAMELESS, notices: { 'row:capability:p0': { kind: 'held' as const, ...NAMELESS } } };
      render(page([], held));
      expect(await screen.findByTestId('git-name-fields')).toBeInTheDocument();
      expect(screen.queryByTestId('recheck-notice')).toBeNull();
      press('ArrowDown');
      expect(screen.queryByTestId('git-name-fields')).toBeNull();
    });
  });

  it('says before any press why it cannot be marked on the default branch, and drafts the request that changes it', () => {
    const { page } = parts(1);
    const { rerender } = render(page([], { hold: { reason: 'branch', detail: 'main' } }));
    const note = screen.getByTestId('recheck-hold');
    expect(note).toHaveTextContent('“Still right” cannot be saved on main.');
    expect(screen.queryByTestId('review-still-right'), 'the act stands in its place').toBeNull();
    expect(screen.getByTestId('review-wrong')).toBeEnabled();
    const ask = within(note).getByRole('link', { name: 'Ask an agent for a branch' });
    ask.addEventListener('click', (event) => event.preventDefault());
    fireEvent.click(ask);
    expect(consumeQueuedAgentChatIntent()).toMatchObject({ mode: 'draft', prompt: expect.stringContaining('is on main, its default branch') });

    rerender(page([], { hold: { reason: 'git', detail: 'merge in progress' } }));
    expect(screen.getByTestId('recheck-hold')).toHaveTextContent(/This cannot be saved now\. \S/);
    expect(within(screen.getByTestId('recheck-hold')).getByRole('link', { name: 'See the document of part 0 in Git' })).toBeInTheDocument();
    expect(screen.queryByTestId('review-still-right')).toBeNull();
    rerender(page([]));
    expect(screen.queryByTestId('recheck-hold')).toBeNull();
    expect(still()).toBeEnabled();
  });

  it('parts the questions by how much of the cited code changed, and offers the tidied ones one answer together', () => {
    const recheck = stalePage();
    const board = boardFor(recheck, {}, new Map([[SHA, FEAT], [TIDY, STYLE]]));
    cited.counts.mockReturnValue(new Map([['capabilities/parser.md', code('capabilities/parser', [place({ changed: 2 })])]]));
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board));
    expect(screen.getAllByTestId('review-heap').map((heap) => heap.textContent)).toEqual(['Small change1', 'Tidy-up commits only2']);
    expect(screen.getAllByRole('option').map((row) => row.textContent), 'a row says its kind to a screen reader').toEqual(['parserSmall changeVault index', 'relationsTidy-up commits onlyVault index', 'schemaTidy-up commits onlyVault index']);
    expect(asked()).toContain('“parser”');
    expect(screen.queryByTestId('recheck-all-still-true')).toBeNull();
    fireEvent.click(screen.getByRole('option', { name: /^relations/ }));
    fireEvent.click(screen.getByRole('button', { name: 'All 2 that were only tidied are still right' }));
    expect(board.settle).toHaveBeenLastCalledWith('tidy', [expect.objectContaining({ name: 'relations' }), expect.objectContaining({ name: 'schema' })], expect.objectContaining({ tier: 'tidy' }));
  });

  it('leaves a part whose correction runs out of the one answer for the tidied ones', () => {
    const recheck = stalePage();
    const board = boardFor(recheck, {}, new Map([[SHA, STYLE], [TIDY, STYLE]]));
    const page = () => view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board);
    const shown = render(page());
    const all = () => screen.queryByTestId('recheck-all-still-true')?.textContent;
    expect(all()).toBe('All 3 that were only tidied are still right');
    const slug = recheck.groups.flatMap((group) => group.rows).find((row) => row.name === 'schema')!.docSlug!;
    const correcting = (phase: string) => {
      const key = ownDraftKey('correction', '/vault', slug);
      chat.turns = new Map([[key, { key, rootPath: '/vault', slug, subject: 'correction', phase, outcome: null, undo: 'none', steps: [], typed: 'x', agent: 'Claude Code' }]]);
      shown.rerender(page());
    };
    correcting('writing');
    expect(all()).toBe('All 2 that were only tidied are still right');
    fireEvent.click(screen.getByTestId('recheck-all-still-true'));
    expect(board.settle).toHaveBeenLastCalledWith('tidy', [expect.objectContaining({ name: 'relations' }), expect.objectContaining({ name: 'parser' })], expect.anything());
    correcting('undone');
    expect(all()).toBe('All 3 that were only tidied are still right');
  });

  describe('No longer right', () => {
    const openFix = (settle = vi.fn(), uncommitted = new Set<string>()) => {
      const { page } = parts(1);
      cited.lines.mockReturnValue({ code: code('capabilities/p0', [place({ pathNow: 'src/moved.ts', changed: 4 }), place({ path: 'src/b.ts', start: 3, end: 5, pathNow: null, changed: 3 })]), isRead: true, isUnread: false });
      const shown = render(page([], { settle, uncommitted }));
      return { ...shown, settle, again: () => shown.rerender(page([], { settle, uncommitted })) };
    };
    const wrong = () => screen.getByRole('button', { name: 'part 0 is no longer right' });

    it('asks what is right in the card, sends it on the press alone, and writes no review', async () => {
      const { settle } = openFix();
      expect(screen.queryByTestId('review-fix')).toBeNull();
      fireEvent.click(wrong());
      const field = within(screen.getByTestId('review-fix')).getByRole('textbox');
      expect(field).toHaveFocus();
      expect(screen.getByTestId('review-correct')).toBeDisabled();
      fireEvent.change(field, { target: { value: 'It reserves first.' } });
      expect(chat.send).not.toHaveBeenCalled();
      fireEvent.click(screen.getByTestId('review-correct'));
      expect(chat.send).toHaveBeenCalledExactlyOnceWith(expect.objectContaining({
        slug: 'capabilities/p0', statement: 'part 0', typed: 'It reserves first.', subject: 'correction', from: 'review',
        cited: ['src/a.ts:L1-L10 (now src/moved.ts)', 'src/b.ts:L3-L5 (the file is gone)'],
      }));
      expect(screen.getByTestId('review-edit').getAttribute('href')).toContain('via=review');
      expect(settle).not.toHaveBeenCalled();
      await act(async () => {});
    });

    it('sends nothing while another folder opens over the documents of the one before', () => {
      const { again } = openFix();
      fireEvent.click(wrong());
      const field = () => within(screen.getByTestId('review-fix')).getByRole('textbox');
      fireEvent.change(field(), { target: { value: 'It reserves first.' } });
      folder.isShown = false;
      again();
      fireEvent.keyDown(field(), { key: 'Enter', metaKey: true, ctrlKey: true });
      expect(screen.getByTestId('review-correct')).toBeDisabled();
      expect(chat.send).not.toHaveBeenCalled();
      expect(field()).toHaveValue('It reserves first.');
    });

    it('says nothing was refused when the send was pressed twice', async () => {
      const { again } = openFix();
      fireEvent.click(wrong());
      fireEvent.change(within(screen.getByTestId('review-fix')).getByRole('textbox'), { target: { value: 'It reserves first.' } });
      const key = ownDraftKey('correction', '/vault', 'capabilities/p0');
      const turn = { key, rootPath: '/vault', slug: 'capabilities/p0', statement: 'part 0', subject: 'correction', typed: 'It reserves first.', agent: 'Claude Code', from: 'review', startedAt: 1, endedAt: null, steps: [], outcome: null, passage: null, undo: 'none', said: null };
      chat.send.mockImplementationOnce(async () => { chat.turns = new Map([[key, { ...turn, phase: 'writing' }]]); return 'working'; });
      await act(async () => { fireEvent.click(screen.getByTestId('review-correct')); });
      chat.turns = new Map([[key, { ...turn, phase: 'undone' }]]);
      again();
      expect(screen.getByTestId('review-fix')).not.toHaveTextContent(en.changeBriefing.review.fix.blocked.working);
      expect(screen.getByTestId('review-correct')).toBeEnabled();
    });

    it('keeps half-typed words over leaving the page, and opens on them', async () => {
      const first = openFix();
      fireEvent.click(wrong());
      fireEvent.change(within(screen.getByTestId('review-fix')).getByRole('textbox'), { target: { value: 'It res' } });
      first.unmount();
      openFix();
      expect(within(screen.getByTestId('review-fix')).getByRole('textbox')).toHaveValue('It res');
      fireEvent.keyDown(within(screen.getByTestId('review-fix')).getByRole('textbox'), { key: 'Escape' });
      expect(wrong()).toHaveAttribute('aria-expanded', 'false');
      await waitFor(() => expect(wrong()).toHaveFocus());
      await waitFor(() => expect(screen.queryByTestId('review-fix')).toBeNull());
      fireEvent.click(wrong());
      expect(within(screen.getByTestId('review-fix')).getByRole('textbox')).toHaveValue('It res');
    });

    const turnIn = ({ again }: { again: () => void }) => (more: object) => {
      const key = ownDraftKey('correction', '/vault', 'capabilities/p0');
      chat.turns = new Map([[key, { key, rootPath: '/vault', slug: 'capabilities/p0', statement: 'part 0', subject: 'correction', typed: 'It reserves first.', agent: 'Claude Code', from: 'review', phase: 'settled', startedAt: 1, endedAt: 2, undoable: true, steps: [], outcome: 'written', passage: null, said: null, undo: 'ready', undoFiles: [], ...more }]]);
      again();
      return screen.getByTestId('review-fix-turn');
    };
    const passage = { line: 9, text: 'It reserves, then charges.', marks: [], stamp: "(a person's answer, 2026-12-28)", under: null };

    it('says written only when the document holds the passage, and Undo is one press', () => {
      const turn = turnIn(openFix());
      expect(turn({ phase: 'writing', outcome: null, undo: 'none' })).toHaveAttribute('data-fix-stage', 'writing');
      expect(screen.queryByTestId('review-fix-undo')).toBeNull();
      expect(turn({ outcome: 'partly' })).not.toHaveTextContent(en.changeBriefing.review.fix.turn.written);
      expect(turn({ outcome: 'partly', passage }), 'a stopped turn whose words did land').toHaveTextContent('Claude Code did not finish, but your correction is in the document.');
      expect(turn({ passage })).toHaveTextContent(en.changeBriefing.review.fix.turn.written);
      expect(screen.getByTestId('review-fix-passage')).toHaveTextContent('It reserves, then charges.');
      fireEvent.click(screen.getByTestId('review-fix-undo'));
      expect(chat.undo).toHaveBeenCalledOnce();
    });

    it('leads to the conversation of a correction that did not go, where its reason stands', () => {
      const run = workRuns.beginTurn({ folder: '/vault', folderName: 'vault', owner: 'dock', runtimeId: 'claude', agent: 'Claude Code', door: 'answer', request: '', startedAt: 1, stop: null });
      const turn = turnIn(openFix());
      turn({ outcome: 'unchanged', undo: 'none', keepKey: 'dock', sessionId: 's-1' });
      fireEvent.click(screen.getByTestId('review-fix-conversation'));
      expect(chat.show).toHaveBeenCalledWith(ownDraftKey('correction', '/vault', 'capabilities/p0'));
      expect(workRuns.read().turnDoor).toMatchObject({ turnId: run, kind: 'conversation' });
      turn({ outcome: 'unchanged', undo: 'none', keepKey: 'dock', sessionId: null });
      expect(screen.queryByTestId('review-fix-conversation'), 'the agent never began').toBeNull();
    });

    it('asks to commit the correction first only while Still right waits for that', () => {
      const words = en.changeBriefing.review.fix;
      const uncommitted = new Set(['capabilities/p0']);
      const turn = turnIn(openFix(vi.fn(), uncommitted));
      turn({ passage });
      expect(screen.getByTestId('recheck-uncommitted')).toBeVisible();
      expect(screen.getByTestId('review-fix-then')).toHaveTextContent(words.thenCommit);
      uncommitted.clear();
      turn({ passage });
      expect(screen.getByTestId('review-still-right')).toBeVisible();
      expect(screen.getByTestId('review-fix-then')).toHaveTextContent(words.thenYou);
    });

    it('closes on a correction that came to nothing, and stays open on one that runs or stands in the document', async () => {
      const turn = turnIn(openFix());
      turn({ phase: 'undone', undo: 'none' });
      expect(wrong()).toBeEnabled();
      fireEvent.click(wrong());
      await waitFor(() => expect(screen.queryByTestId('review-fix')).toBeNull());
      fireEvent.click(wrong());
      expect(screen.getByTestId('review-fix')).toBeVisible();
      for (const more of [{ passage }, { phase: 'writing', outcome: null }]) {
        turn(more);
        expect(wrong()).toBeDisabled();
      }
    });
  });

  describe('the evidence', () => {
    const PATCH = "@@ -3,3 +7,4 @@\n if (paid) {\n-  send(order);\n+  send(order, receipt);\n+  log(order);\n }\n";
    const show = (places: CitedPlace[], changes: RowChanges | null = null) => {
      cited.lines.mockReturnValue({ code: code('capabilities/p0', places, 'Sends one receipt.'), isRead: true, isUnread: false });
      const { page } = parts(1);
      render(page([], { changesOf: () => changes }));
      return within(screen.getByTestId('review-code')).getByRole('region');
    };
    const commits = (count: number) => Array.from({ length: count }, (_, at) => ({ commit: String(at).padStart(40, '0'), subject: `fix: step ${at}`, committedAt: '2026-12-16T05:02:00Z', breaking: false, reverts: false }));
    const changed = (extra: Partial<RowChanges> = {}): RowChanges => ({ commits: commits(7), areCommitsRead: true, files: [{ path: 'src/refund.ts', earlierNames: [] }], areFilesRead: true, comparedFrom: 'a'.repeat(40), source: null, key: 'k', ...extra });
    const diff = (path: string, extra: object = {}) => ({ commit: 'a'.repeat(40), path, refused: false, diff: `@@ -1,2 +1,2 @@\n keep\n-old ${path}\n+new ${path}\n`, lines: 4, cut: false, ...extra });

    it('sets the cited lines as they were over what they are now, after one sentence that counts them and the commits', () => {
      const panel = show([place({ path: 'src/pay.ts', start: 3, end: 5, pathNow: 'src/receipt.ts', changed: 1, added: 1, patch: PATCH })], changed());
      expect(screen.getByTestId('review-says')).toHaveTextContent('Sends one receipt.');
      expect(screen.getByTestId('review-evidence')).toHaveTextContent('1 of the 3 lines it cites changed');
      const shown = within(panel).getByTestId('review-place');
      expect(shown).toHaveTextContent('src/pay.ts:3–5(now src/receipt.ts)Code on Dec 10Code now');
      expect([...shown.querySelectorAll('[data-line=changed]')].map((line) => [...line.children].map((side) => side.textContent))).toEqual([
        ['4-  send(order);', '8+  send(order, receipt);', '', '9+  log(order);'],
      ]);
      expect([...shown.querySelectorAll('mark')].map((mark) => mark.textContent)).toEqual([', receipt']);
      expect(screen.queryByTestId('recheck-changes'), 'the rest of the file is not the evidence').toBeNull();
      expect(within(panel).getByRole('heading', { name: '7 commits changed the code since' })).toBeInTheDocument();
      expect(shown.compareDocumentPosition(screen.getByTestId('review-commits')) & Node.DOCUMENT_POSITION_PRECEDING).toBeTruthy();
      expect(screen.getAllByTestId('recheck-commit')).toHaveLength(3);
      fireEvent.click(screen.getByRole('button', { name: 'Show 4 more commits' }));
      expect(screen.getAllByTestId('recheck-commit')).toHaveLength(7);
    });

    it('says of each place that shows no lines why, the unchanged one first', () => {
      const panel = show([place({ path: 'src/same.ts' }), place({ path: 'src/key.ts', refused: true, changed: 10 }), place({ path: 'src/gone.ts', pathNow: null, changed: 10, patch: '@@ -1,1 +0,0 @@\n-gone();\n' })]);
      expect([...panel.children].filter((child) => child !== screen.queryByTestId('review-commits')).map((child) => child.textContent)).toEqual([
        'src/same.ts:1–10 · These lines are the same.',
        'src/key.ts:1–10 · This file may contain a secret, so its diff stays hidden.'.replace(/·.*/, `· ${en.changeBriefing.patchWithheld}`),
        expect.stringContaining('The file is gone'),
      ]);
    });

    it('folds the cited lines nobody touched to one line, before what changed', () => {
      const kept = place({ path: 'src/kept.ts', pathNow: 'src/kept.ts', start: 3, end: 11, patch: `@@ -3,9 +8,9 @@\n${Array.from({ length: 9 }, (_, at) => ` rule ${at}\n`).join('')}` });
      const panel = show([place({ path: 'src/pay.ts', start: 3, end: 5, changed: 1, added: 1, patch: PATCH }), kept]);
      const beside = within(panel).getByTestId('review-place-kept');
      expect(beside.compareDocumentPosition(within(panel).getByTestId('review-place')) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
      expect(beside).toHaveTextContent(/^9 cited lines, unchangedsrc\/kept\.ts:8–16$/);
      fireEvent.click(within(beside).getByRole('button'));
      expect(beside).toHaveTextContent('rule 0');
    });

    it('names the commit that took the file away', () => {
      cited.lines.mockReturnValue({ code: code('capabilities/p0', [place({ pathNow: null, changed: 10, removedBy: { commit: 'c'.repeat(40), subject: 'refactor: remove RSS feed support', committedAt: '2026-12-16T05:02:00Z' } })]), isRead: true, isUnread: false });
      const { page } = parts(1);
      render(page([], { changesOf: () => null }));
      expect(screen.getByTestId('recheck-commit')).toHaveTextContent('refactor: remove RSS feed support');
    });

    it('says that Git could not read the lines, not that none are cited', () => {
      cited.lines.mockReturnValue({ code: null, isRead: true, isUnread: true });
      const { page } = parts(1);
      render(page([], { changesOf: () => null }));
      expect(screen.getByTestId('review-evidence')).toHaveTextContent('Git could not read the lines it cites');
    });

    it('shows what else changed where the cited lines are the same, or the document cites none', () => {
      git.read.mockReturnValue({ lines: [diff('src/refund.ts')], isRead: true });
      const panel = show([place()], changed({ files: [{ path: 'src/refund.ts', earlierNames: ['lib/refund.ts'] }] }));
      expect(screen.getByTestId('review-evidence')).toHaveTextContent('The 10 lines it cites are the same. Other lines changed');
      expect(within(panel).getByTestId('recheck-lines')).toHaveTextContent('old src/refund.ts');
      expect(within(panel).getByTestId('recheck-cited-as')).toHaveTextContent('The document still says lib/refund.ts.');
    });

    it('takes no answer while the lines are read, and one once Git could not say', () => {
      git.read.mockReturnValue({ lines: null, isRead: false });
      show([], changed());
      expect(still()).toHaveAttribute('aria-disabled', 'true');
      expect(screen.getByTestId('review-code')).toHaveTextContent('Reading the lines changed since the last check…');
      cleanup();
      git.read.mockReturnValue({ lines: null, isRead: true });
      show([], changed({ commits: null }));
      expect(screen.getByText('The commits since the last check could not be read.')).toBeInTheDocument();
      expect(still()).not.toHaveAttribute('aria-disabled', 'true');
      fireEvent.click(screen.getByRole('button', { name: 'Retry diff' }));
      expect(git.look).toHaveBeenCalled();
    });

    it('opens one file of several, and says of each why it shows no line', () => {
      const names = ['a', 'b', 'c', 'd', 'e', 'f'].map((name) => `src/${name}.ts`);
      git.read.mockReturnValue({ isRead: true, lines: [
        diff(names[0]!, { cut: true }), diff(names[1]!, { refused: true, diff: null }), diff(names[2]!, { diff: '' }),
        diff(names[3]!, { diff: 'Binary files a/x and b/x differ\n' }), diff(names[4]!), diff(names[5]!),
      ] });
      const body = show([], changed({ files: names.map((path) => ({ path, earlierNames: [] })) }));
      const file = (at: number) => within(body).getByRole('button', { name: new RegExp(`^${names[at]}`) });
      expect(body).toHaveTextContent('6 changed files');
      expect(file(0), 'a cut diff has no true count').not.toHaveTextContent('+1');
      expect(file(4)).toHaveTextContent('+1');
      expect(body).toHaveTextContent('only its first 3 lines are shown');
      for (const at of [1, 2, 3]) fireEvent.click(file(at));
      for (const said of [en.changeBriefing.patchWithheld, en.changeBriefing.recheck.linesSame, en.changeBriefing.patchBinary]) expect(body).toHaveTextContent(said);
      fireEvent.click(within(body).getByRole('button', { name: /1 more/ }));
      expect(file(5)).toBeInTheDocument();
    });
  });

  describe('what a press could not do', () => {
    const notices = () => screen.getAllByTestId('recheck-notice').map((line) => line.textContent);

    it('names a document left as it was because it changed, and one that could not be read, without blaming Git', () => {
      const { page } = parts(3);
      render(page([], { notices: { 'row:capability:p1': { kind: 'edited', keys: ['capability:p1'], unread: ['part 2'] } } }));
      expect(screen.getByTestId('review-receipts')).toHaveTextContent('part 1 changed after the list was read, so it was left as it is.');
      expect(notices()).toEqual(['Not marked: part 2 could not be read.']);
    });

    it('names a document saved while it was committed, and points to Undo only where Undo works', () => {
      const { page } = parts(1);
      render(page([], { presses: { 'press-1': pressOn('capability:x', 'relations', { names: ['relations', 'schema'], rewritten: ['relations'], diskDiffers: ['schema'] }) } }));
      expect(notices()).toEqual([expect.stringContaining('relations changed while Atlas was committing'), expect.stringContaining('schema changed while Git was committing')]);
      expect(notices()[0]).toContain('Undo takes that text back as well');
      expect(notices()[1]).not.toContain('Undo');
    });

    it('says what is missing when Git can make neither the mark nor its Undo, and does not say Git refused a press that stopped before it', () => {
      const { page } = parts(1);
      const hold = { reason: 'git' as const, detail: 'no name or email for commits' };
      const { rerender } = render(page([], { notices: { 'press-1': { kind: 'undo-held', ...hold }, 'row:capability:p0': { kind: 'held', ...hold } } }));
      const missing = 'Git has no name or email for your commits here';
      expect(notices().sort()).toEqual([expect.stringContaining(`Not marked. ${missing}`), expect.stringContaining(`Not undone. ${missing}`)]);
      rerender(page([], { notices: { 'row:capability:p0': { kind: 'failed', detail: 'no Git repository' } } }));
      expect(notices()).toEqual(['Not marked (no Git repository).']);
    });
  });

  it('says all is settled without claiming the map is right, keeps the last Undo, and offers what was merged', () => {
    const { recheck } = parts(3);
    const onSeeMerged = vi.fn();
    const board = boardFor(recheck, { settled: 3, presses: { 'press-1': pressOn('capability:p2', 'part 2') } });
    board.triage = triageRecheck(recheck, new Map(), 'en', { hidden: everyStand(recheck) });
    render(view({ recheck, availability: 'measured', reading: false, mapCheck: null }, 'en', board, onSeeMerged));
    expect(screen.getByRole('heading', { level: 2 })).toHaveTextContent('All settled. No document is older than the code it cites.');
    expect(screen.queryByTestId('recheck-empty')).toBeNull();
    fireEvent.click(screen.getByTestId('recheck-undo'));
    expect(board.undo).toHaveBeenCalledWith('press-1');
    fireEvent.click(screen.getByRole('button', { name: 'See what was merged' }));
    expect(onSeeMerged).toHaveBeenCalled();
  });
});
