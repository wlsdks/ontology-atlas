import { choosePeriod, openChanges, type ChangesOptions } from '@/tests/helpers/change-briefing-page-harness';
import type { OperationFakes } from '@/tests/helpers/fake-operations';
import { act, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import type { Fetched, LookStart, MergedSinceLook, WhichLook } from '@/shared/contract/git-history';
import { lookAtGitAgain } from '@/shared/lib/open-vault/git-look';
import { LOOKED_AFTER_MS } from '../../model/use-look-kept';

/** Far from the turn of a year, where a day of the last one is written with its year. */
const NOW = new Date('2026-06-17T12:00:00Z');
vi.setSystemTime(NOW);

const HOUR = 60 * 60_000;
const ago = (ms: number) => new Date(Date.now() - ms).toISOString();
const LOOKED = ago(70 * HOUR);
const TIP = 'c'.repeat(40);
const BASE = 'b'.repeat(40);
const OLDER = 'd'.repeat(40);
/** The commit the days are read at in the fake, which may be older than the one the bookmark is read at. */
const DRAWN = 'a'.repeat(40);

const kept = (base = BASE, at = LOOKED): LookStart => ({ kind: 'kept', at, snapshot: `after-${base}`, base });

const look = (start: LookStart, rest: Partial<MergedSinceLook> = {}): MergedSinceLook => ({
  sourceRoot: '/repository', isOfOpenRepository: true, branch: 'main', line: 'l'.repeat(64), tip: TIP, start, hasBefore: false, fetched: { kind: 'at', at: ago(14 * HOUR) }, ...rest,
});

const commit = (at: number, subject = `feat: change ${at}`) => ({ hash: String(at).padStart(40, '0'), subject, message: subject, committedAt: ago(at * HOUR), paths: [`src/part-${at}.ts`] });

const span = (commits: ReturnType<typeof commit>[]) => ({
  status: 'measured', sourceRoot: '/repository', snapshot: 'span', head: TIP, base: BASE, tip: TIP, limit: 2000, partialReasons: [], commits, netPaths: [],
});

const WEEKEND = span(Array.from({ length: 7 }, (_, at) => commit(at + 1)));

/** The page over a bookmark: `read` answers for either look, `spans` holds the changes after each commit. */
async function open(read: (which: WhichLook) => MergedSinceLook, spans: Record<string, unknown> = { [BASE]: WEEKEND }, options: ChangesOptions = {}) {
  const marks: unknown[] = [];
  const page = await openChanges({
    operations: bookmark(read),
    wrap: (invoke) => async (command, args) => {
      if (command === 'last_place_write') { marks.push(args); return undefined; }
      if (!command.endsWith('_release_span')) return invoke(command, args);
      const answer = spans[args.base as string];
      if (answer === undefined) throw new Error('fixture span failed');
      return answer;
    },
    ...options,
  });
  return { page, marks };
}

const bookmark = (read: (which: WhichLook) => MergedSinceLook): OperationFakes => ({ merged_since: ({ which }) => ({ kind: 'read', since: read(which) }) });

const mergedTab = () => screen.getByTestId('changes-tab-merged');
const range = () => screen.getByTestId('briefing-range').textContent;
const periods = () => screen.getAllByRole('option').map((option) => option.textContent);

/** Somebody moves the pointer over the drawn list and stays past the time that counts as a look. */
async function stayAndMove() {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'], now: NOW });
  vi.spyOn(document, 'hasFocus').mockReturnValue(true);
  fireEvent.pointerMove(window);
  await act(() => vi.advanceTimersByTimeAsync(LOOKED_AFTER_MS * 2));
}

beforeEach(() => { vi.setSystemTime(NOW); });
afterEach(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

describe('Merged since the last look', () => {
  it('opens on every change after the commit last seen, says how many on its tab, and reads no dates', async () => {
    const { page } = await open(() => look(kept()));
    await waitFor(() => expect(mergedTab()).toHaveTextContent('Merged · 7'));
    expect(await screen.findByTestId('change-digest-headline')).toHaveTextContent(/^7/);
    expect(range()).toMatch(/^Since \w{3}, \w{3} \d+, \d\d:\d\d$/);
    expect(screen.getByTestId('since-fetch')).toHaveTextContent('Last fetch 14 hours ago. What was merged on the remote since then shows after another fetch.');
    expect(page.bridge.calls('git_change_briefing')).toHaveLength(0);
    expect(page.bridge.calls('git_source_briefing')).toHaveLength(0);
  });

  it.each<[string, Fetched, string | null]>([
    ['the age of the last fetch', { kind: 'at', at: ago(14 * HOUR) }, 'Last fetch 14 hours ago.'],
    ['that none is recorded', { kind: 'never-recorded' }, 'No fetch of main is recorded, so merges on the remote may be missing here.'],
    ['nothing of a remote there is not', { kind: 'no-remote' }, null],
  ])('says that nothing is new without a count or an empty stage, and %s', async (_, fetched, line) => {
    await open(() => look(kept(), { fetched }), { [BASE]: span([]) });
    expect(await screen.findByTestId('since-none')).toHaveTextContent("No new merges in this computer's copy of main.");
    expect(mergedTab()).toHaveTextContent(/^Merged$/);
    expect(screen.queryByTestId('change-digest')).toBeNull();
    expect(screen.getByRole('button', { name: 'Go to the latest changes' })).toBeVisible();
    if (line === null) expect(screen.queryByTestId('since-fetch')).toBeNull();
    else expect(screen.getByTestId('since-fetch')).toHaveTextContent(line);
  });

  it('counts what Atlas committed for itself as nothing new', async () => {
    await open(() => look(kept()), { [BASE]: span([{ ...commit(1, 'docs: recheck 2 concepts against the code'), paths: ['docs/ontology/capabilities/checkout.md'] }]) });
    expect(await screen.findByTestId('since-none')).toBeVisible();
    expect(mergedTab()).toHaveTextContent(/^Merged$/);
  });

  it.each(['gone', 'cut'] as const)('reads the days since the look where the commit is %s, and gives no number', async (kind) => {
    const { page } = await open(() => look({ kind, at: LOOKED }));
    expect(await screen.findByTestId('since-lost')).toHaveTextContent(kind === 'gone' ? 'main no longer has the commit you last saw' : 'run git fetch --unshallow');
    expect(range()).toMatch(/^Since \w{3}, \w{3} \d+$/);
    await screen.findByTestId('change-digest');
    expect(page.bridge.calls('git_change_briefing')).toHaveLength(1);
    expect(mergedTab()).toHaveTextContent(/^Merged$/);
  });

  it.each([true, false])('leads to Git where it shows the repository read, which is %s', async (isOfOpenRepository) => {
    await open(() => look(kept(), { isOfOpenRepository }), { [BASE]: span([]) });
    await screen.findByTestId('since-fetch');
    expect(screen.queryByTestId('since-fetch-in-git') !== null).toBe(isOfOpenRepository);
  });

  it('goes back one look and returns, with the focus on the way that is left', async () => {
    await open((which) => (which === 'latest' ? look(kept(), { hasBefore: true }) : look(kept(OLDER, ago(200 * HOUR)), { hasBefore: true })), { [BASE]: span([]), [OLDER]: WEEKEND });
    await screen.findByTestId('since-none');
    const [earlier, later] = [await screen.findByRole('button', { name: 'The look before' }), screen.getByRole('button', { name: 'The latest look' })];
    expect(later).toBeDisabled();
    earlier.focus();
    fireEvent.click(earlier);
    expect(await screen.findByTestId('change-digest-headline')).toHaveTextContent(/^7/);
    expect(earlier).toBeDisabled();
    expect(later).toHaveFocus();
    fireEvent.click(later);
    expect(await screen.findByTestId('since-none')).toBeVisible();
    expect(earlier).toHaveFocus();
  });

  it('leads from nothing new back to the changes last seen by name, and to the newest day where there are none', async () => {
    await open((which) => (which === 'latest' ? look(kept(), { hasBefore: true }) : look(kept(OLDER, ago(200 * HOUR)), { hasBefore: true })), { [BASE]: span([]), [OLDER]: WEEKEND });
    fireEvent.click(await screen.findByRole('button', { name: 'See the last changes again' }));
    expect(await screen.findByTestId('change-digest-headline')).toHaveTextContent(/^7/);
    expect(screen.getByRole('button', { name: 'The latest look' })).toHaveFocus();
    expect(screen.queryByRole('button', { name: 'Go to the latest changes' })).toBeNull();
  });

  it('holds a picked period until the next visit begins', async () => {
    let start = kept();
    const { page } = await open(() => look(start));
    await screen.findByTestId('change-digest');
    await choosePeriod('Week');
    expect(range()).not.toMatch(/^Since/);
    await page.leaveAndReturn();
    await screen.findByTestId('change-digest');
    expect(range()).not.toMatch(/^Since/);
    start = kept(BASE, ago(HOUR));
    act(() => { lookAtGitAgain(); });
    await waitFor(() => expect(range()).toMatch(/^Since/));
  });

  it('keeps the list drawn while newer merges are read, then adds them', async () => {
    let now = look(kept());
    let release = () => {};
    const newer = { ...now, tip: 'e'.repeat(40), start: { ...kept(), snapshot: 'newer' } as LookStart };
    await openChanges({
      operations: bookmark(() => now),
      wrap: (invoke) => async (command, args) => {
        if (!command.endsWith('_release_span')) return invoke(command, args);
        if (args.snapshot !== 'newer') return WEEKEND;
        await new Promise<void>((resolve) => { release = resolve; });
        return span([...WEEKEND.commits, commit(9)]);
      },
    });
    expect(await screen.findByTestId('change-digest-headline')).toHaveTextContent(/^7/);
    now = newer;
    act(() => { lookAtGitAgain(); });
    await act(async () => undefined);
    expect(screen.getByTestId('change-digest-headline')).toHaveTextContent(/^7/);
    await act(async () => release());
    await waitFor(() => expect(screen.getByTestId('change-digest-headline')).toHaveTextContent(/^8/));
  });

  it('asks again where the branch moved between the two reads, without a failure', async () => {
    let asked = 0;
    await openChanges({
      operations: bookmark(() => { asked += 1; return look({ ...kept(), snapshot: asked === 1 ? 'old' : 'new' } as LookStart); }),
      wrap: (invoke) => async (command, args) => {
        if (!command.endsWith('_release_span')) return invoke(command, args);
        return args.snapshot === 'old' ? { ...span([]), status: 'stale' } : WEEKEND;
      },
    });
    expect(await screen.findByTestId('change-digest-headline')).toHaveTextContent(/^7/);
    expect(screen.queryByTestId('briefing-status')).toBeNull();
  });

  it('leaves the commits being read in place when newer ones arrive', async () => {
    let now = look(kept());
    const read: unknown[] = [];
    await openChanges({
      operations: bookmark(() => now),
      wrap: (invoke) => async (command, args) => {
        if (!command.endsWith('_release_span')) return invoke(command, args);
        read.push(args.snapshot);
        return args.snapshot === 'newer' ? span([...WEEKEND.commits, commit(9)]) : WEEKEND;
      },
    });
    await screen.findByTestId('change-digest-headline');
    fireEvent.click(screen.getByTestId('change-originals'));
    now = { ...now, tip: 'e'.repeat(40), start: { ...kept(), snapshot: 'newer' } as LookStart };
    act(() => { lookAtGitAgain(); });
    await act(async () => undefined);
    expect(read).not.toContain('newer');
    fireEvent.click(screen.getByTestId('change-back-to-summary'));
    await waitFor(() => expect(screen.getByTestId('change-digest-headline')).toHaveTextContent(/^8/));
  });

  it('shows the failure and keeps no look when the changes cannot be read', async () => {
    const { marks } = await open(() => look(kept()), {});
    expect(await screen.findByTestId('briefing-status')).toHaveAttribute('data-briefing-failure', 'readError');
    await stayAndMove();
    expect(marks).toEqual([]);
  });
});

describe('Merged before any look was kept', () => {
  it('opens on a day, offers no such period, and says what comes next once the look is kept', async () => {
    const { marks } = await open(() => look({ kind: 'first' }));
    await screen.findByTestId('change-digest');
    expect(range()).not.toMatch(/^Since/);
    expect(mergedTab()).toHaveTextContent(/^Merged$/);
    fireEvent.click(screen.getByRole('combobox', { name: 'Period' }));
    expect(periods()).not.toContain('Since you last looked');
    fireEvent.keyDown(document.activeElement!, { key: 'Escape' });
    expect(screen.getByTestId('since-first')).toBeEmptyDOMElement();
    await stayAndMove();
    expect(screen.getByTestId('since-first')).toHaveTextContent('Next time, Merged opens on what was merged after this visit.');
    expect(marks).toEqual([{ rootPath: expect.any(String), record: { line: 'l'.repeat(64), tip: DRAWN } }]);
  });

  it('reads the days as before where no bookmark can be read', async () => {
    await openChanges();
    await screen.findByTestId('change-digest');
    expect(range()).not.toMatch(/^Since/);
    expect(screen.queryByTestId('since-first')).toBeNull();
  });
});
