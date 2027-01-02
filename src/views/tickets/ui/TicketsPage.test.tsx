import { act, fireEvent, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';
import type { BranchWithoutTicket, LeftGroup, LeftInTicket, OpenedTicket, TicketRow, TicketsRuleOutput, TicketsUnread } from '@/shared/contract/tickets';
import { wroteInApp } from '@/shared/lib/edit-provenance/app-write-windows';
import { ticketToStart } from '@/shared/lib/started-work/ticket-to-start';
import { clearArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory-store';
import { ticketsSearch } from '@/shared/lib/navigation/screen-searches';
import { ToastProvider } from '@/shared/ui/toast/toast';
import { renderScreenInRouter } from '@/tests/helpers/app-router';
import { invokeOf } from '@/tests/helpers/fake-operations';
import { FixedLocalVault, type FixedVault } from '@/tests/helpers/fixed-local-vault';
import { waitFor } from '@/tests/helpers/wait-for';

import { openedOf, rowOf } from '../model/ticket.fixture';
import { TicketsPage } from './TicketsPage';

const invoke = vi.hoisted(() => ({ now: (_command: string, _input?: unknown): Promise<unknown> => Promise.reject(new Error('nothing answers')) }));
vi.mock('@tauri-apps/api/core', async (original) => ({ ...(await original<object>()), invoke: (command: string, input?: unknown) => invoke.now(command, input), isTauri: () => true, Channel: class { onmessage = () => {}; } }));

const repository = vi.hoisted(() => ({ root: '/shop', isShownInGit: true }));
vi.mock('@/features/harness-report', async (original) => ({ ...(await original<object>()), useCodeRepository: () => ({ root: repository.root, isShownInGit: repository.isShownInGit, goneProject: null, attempt: 0, readAgain: () => undefined }) }));

/** The map the window holds; none where a test does not ask by it. */
const held = vi.hoisted(() => ({ map: null as { openId: number; revision: number; look: number } | null }));
vi.mock('@/entities/vault-session', async (original) => ({ ...(await original<object>()), useAskedMap: () => held.map }));

const LANGUAGES = { en, ja, ko, zh };
const RULE: Extract<TicketsRuleOutput, { kind: 'read' }> = { kind: 'read', files: ['AGENTS.md'], havingIt: [], takesBackFrom: [], linesThere: null, isNew: false, text: 'Write a ticket first.', seen: 'x' };
const closed = { kind: 'closed', closedAt: '2026-12-28T05:52:00.000Z', left: 0 } as const;

/** Goes on from test to test, so that no answer of an earlier one still stands. */
let stamp = 0;
const asked = { settled: [] as string[], opened: [] as string[], written: [] as unknown[] };

/** One repository's tickets as Rust keeps them: a removed one is gone from the list until it is put back. */
function shop(rows: TicketRow[], { rule = RULE, unread = null, opened = {}, groups = [], older = [], settles = true, about = {}, isAboutUnread = false, written = Promise.resolve(), searched = Promise.resolve(), withoutTicket = [] }: { searched?: Promise<void>; withoutTicket?: BranchWithoutTicket[]; rule?: TicketsRuleOutput; unread?: TicketsUnread | null; opened?: Partial<OpenedTicket>; groups?: LeftGroup[]; /** Finished ones the list leaves out. */ older?: TicketRow[]; settles?: boolean; /** The numbers Rust finds about a concept, by its slug. */ about?: Record<string, string[]>; isAboutUnread?: boolean; /** Until this, a ticket is still being written. */ written?: Promise<void> } = {}) {
  stamp += 1;
  const removed = new Set<string>();
  const listed = () => rows.filter(({ number }) => !removed.has(number));
  invoke.now = invokeOf({
    tickets_stamp: () => ({ stamp: `${stamp}` }),
    tickets_list: () => (unread ? { kind: 'unread', why: unread } : { kind: 'read', rows: listed().map((row) => ({ kind: 'ticket', row })), keeps: { groups }, withoutTicket, older: older.length, isStillReading: false, map: 'not-asked', stamp: `${stamp}` }),
    ticket_open: ({ number }) => {
      asked.opened.push(number);
      const row = [...listed(), ...older].find((each) => each.number === number);
      return row ? { kind: 'open', ticket: openedOf({ row, asked: row.title, ...opened }) } : { kind: 'gone' };
    },
    ticket_links: () => ({ kind: 'read', tickets: [], notLinked: [], goesOn: false }),
    tickets_search: async ({ part, among, skip }) => {
      await searched;
      if (among === 'older') return { kind: 'read', rows: older.slice(skip, skip + 2).map((row) => ({ kind: 'ticket', row })), hasMore: older.length > skip + 2, isStillReading: false };
      if (isAboutUnread) return { kind: 'unread', why: 'unreadable' };
      const numbers = part?.kind === 'concept' ? (about[part.slug] ?? []) : [];
      return { kind: 'read', rows: [...listed(), ...older].filter(({ number }) => numbers.includes(number)).map((row) => ({ kind: 'ticket', row })), hasMore: false, isStillReading: false };
    },
    tickets_rule: () => rule,
    work_without_ticket: () => ({ kind: 'read', map: 'not-asked', work: withoutTicket.map((of) => ({ of, places: [] })) }),
    tickets_over_time: () => ({ kind: 'told', tickets: [], rewrites: [], others: [], hasOlder: false, reading: 0, days: [], forPerson: { count: 0, lines: [] }, isStillReading: false, isGitUnread: false, laterNotAsked: 0 }),
    tickets_outside_scope: () => ({
      kind: 'told', standing: { kind: 'none-merged' }, parts: [], map: 'read', fewestTickets: 8, isKept: true, isMapHistoryKnown: true, calmer: [],
      basis: { days: 90, merged: 0, compared: 0, withoutScope: 0, needsMap: 0, notReadable: 0, openTickets: rows.length, lastMergedAt: null },
    }),
    ticket_remove: {
      offer: ({ number, how }) => {
        if (how === 'remove') removed.add(number);
        else removed.delete(number);
        stamp += 1;
        return { shown: null };
      },
      press: () => [{ kind: 'done', did: null }],
    },
    ticket_settle: {
      offer: ({ lines, how }) => {
        asked.settled.push(`${how} ${lines.map(({ ticket, line }) => `${ticket} ${line}`).join()}`);
        return { shown: null };
      },
      press: () => [{ kind: 'done', did: { notSettled: settles ? [] : [{ ticket: 'T-1', line: 'L1', why: 'not-saved' }] } }],
    },
    ticket_write: {
      offer: (input) => {
        asked.written.push(input);
        return { shown: null };
      },
      press: async () => {
        await written;
        return [{ kind: 'done', did: { number: 'T-9', notSettled: [] } }];
      },
    },
  }, () => Promise.resolve(null));
}

async function show(address = '/ko/tickets/', vault: FixedVault = {}) {
  window.history.replaceState({}, '', address);
  const locale = address.split('/')[1] as keyof typeof LANGUAGES;
  return renderScreenInRouter((search) => (
    <IntlProvider locale={locale} messages={LANGUAGES[locale]} timeZone="UTC">
      <ToastProvider>
        <FixedLocalVault vault={vault}><TicketsPage search={search} /></FixedLocalVault>
      </ToastProvider>
    </IntlProvider>
  ), { validateSearch: ticketsSearch });
}

/** The open folder as the app holds it, with what was read of its agents' files. */
const openFolder = (path: string, files: FixedVault['agentConfigStatus']): FixedVault => ({ handle: { name: 'shop', rootPath: path } as unknown as FileSystemDirectoryHandle, agentConfigStatus: files });

beforeEach(() => {
  repository.root = '/shop';
  repository.isShownInGit = true;
  asked.settled = [];
  asked.opened = [];
  asked.written = [];
  clearArrivalMemory();
  // A notice outlives the page that gave it, also from test to test.
  toast.dismiss();
});
afterEach(() => vi.restoreAllMocks());

describe('a ticket its agent closed and main does not have', () => {
  const row = rowOf('T-2', { agentNow: 'works', report: closed, outside: 3, sharesWith: ['T-1'], places: [{ kind: 'path', path: 'src/cart' }] });

  it('tells it as its state in the row, then what has to be acted on, and the places last', async () => {
    shop([row]);
    await show();
    const drawn = await screen.findByTestId('ticket-row-T-2');
    expect(drawn.textContent).toContain(ko.tickets.standing.done);
    expect(drawn.textContent).toContain('범위 밖 파일 3, T-1 티켓과 같은 파일, src/cart');
    expect(drawn.textContent, 'no time it is going on for').not.toContain('째');
  });

  it('tells the same state at its head, and waits for no more results', async () => {
    shop([row], { opened: { doneWhen: [{ text: 'the cart keeps', met: 'not-checked', how: null, by: null, checkedAt: null, changedSince: null, earlier: [] }] } });
    await show();
    expect((await screen.findByTestId('ticket-standing')).textContent).toContain(ko.tickets.standing.done);
    expect(screen.getByTestId('ticket-now').dataset.now).toBe('stands');
    expect(screen.getByTestId('ticket-paper').textContent).toContain(ko.tickets.resultsNever);
  });
});

it('hands a ticket nobody took to Work, by its number and its repository', async () => {
  shop([rowOf('T-4', { state: 'not-taken', agentNow: 'not-known', beganAt: null, branch: null })]);
  const { router } = await show('/ko/tickets/?ticket=T-4');
  fireEvent.click(await screen.findByRole('link', { name: ko.tickets.notTaken.start }));
  await waitFor(() => expect(router.state.location.pathname).toBe('/ko/work-status/'));
  expect(ticketToStart.take()).toEqual({ number: 'T-4', title: rowOf('T-4').title, repository: '/shop' });
});

it('writes a ticket for a branch that has none, with words of its own', async () => {
  const pay: BranchWithoutTicket = { branch: 'fix/pay', folder: '/shop-worktrees/pay', task: null, lastCommitAt: '2026-12-28T05:52:00.000Z' };
  shop([rowOf('T-5')], { withoutTicket: [pay] });
  const { router } = await show('/ko/tickets/?view=new');
  fireEvent.change(await screen.findByTestId('ticket-new-asked'), { target: { value: 'another thing' } });
  await act(() => router.navigate({ to: '/ko/tickets/', search: { view: 'without-ticket' } } as never));
  fireEvent.click(await screen.findByTestId('work-without-ticket-write'));
  expect((await screen.findByTestId('ticket-new-of')).textContent).toContain('fix/pay');
  const words = screen.getByTestId<HTMLTextAreaElement>('ticket-new-asked');
  expect(words.value).toBe('');
  fireEvent.change(words, { target: { value: 'pay in parts' } });
  fireEvent.click(screen.getByTestId('ticket-new-make'));
  await waitFor(() => expect(asked.written).toEqual([{ repositoryPath: '/shop', asked: 'pay in parts', from: [], worktree: '/shop-worktrees/pay' }]));
  await waitFor(() => expect(router.state.location.search).toMatchObject({ ticket: 'T-9' }));
});

it('keeps the words and says so where the branch got its ticket while the person wrote', async () => {
  shop([rowOf('T-5', { branch: 'fix/pay' })], { withoutTicket: [] });
  const { router } = await show('/ko/tickets/?view=new&about=fix/pay');
  expect((await screen.findByRole('alert')).textContent).toContain('T-5');
  fireEvent.change(screen.getByTestId('ticket-new-asked'), { target: { value: 'pay in parts' } });
  expect(screen.getByTestId('ticket-new-make')).toBeDisabled();
  fireEvent.click(screen.getByTestId('ticket-new-open-it'));
  await waitFor(() => expect(router.state.location.search).toMatchObject({ ticket: 'T-5' }));
  await act(() => router.navigate({ to: '/ko/tickets/', search: { view: 'new', about: 'fix/pay' } } as never));
  expect((await screen.findByTestId<HTMLTextAreaElement>('ticket-new-asked')).value).toBe('pay in parts');
});

describe('Undo of a removed ticket', () => {
  const rows = [rowOf('T-5'), rowOf('T-4', { state: 'not-taken', agentNow: 'not-known', beganAt: null, branch: null })];
  const openedNumber = () => screen.queryByTestId('ticket-open')?.dataset.ticket;
  const remove = async () => {
    fireEvent.click(await screen.findByTestId('ticket-remove'));
    await waitFor(() => expect(openedNumber()).toBe('T-5'));
    return screen.findByRole('button', { name: ko.tickets.remove.undo });
  };

  it('opens the ticket it put back', async () => {
    shop(rows);
    await show('/ko/tickets/?ticket=T-4');
    fireEvent.click(await remove());
    await waitFor(() => expect(openedNumber()).toBe('T-4'));
    await waitFor(() => expect(screen.getByTestId('ticket-row-T-4').getAttribute('aria-current')).toBe('true'));
  });

  it('is offered for half a minute, as nothing asked before the ticket went', async () => {
    shop(rows);
    await show('/ko/tickets/?ticket=T-4');
    vi.useFakeTimers({ shouldAdvanceTime: true });
    try {
      await remove();
      await act(() => vi.advanceTimersByTimeAsync(28_000));
      const undo = screen.getByRole('button', { name: ko.tickets.remove.undo });
      await act(() => vi.advanceTimersByTimeAsync(4_000));
      expect(undo.isConnected).toBe(false);
    } finally {
      vi.useRealTimers();
    }
  });

  it('leaves the tickets of another repository as they are', async () => {
    shop(rows);
    const { rerender, router } = await show('/ko/tickets/?ticket=T-4');
    const undo = await remove();
    repository.root = '/other';
    rerender();
    await waitFor(() => expect(openedNumber()).toBe('T-5'));
    await act(async () => { fireEvent.click(undo); });
    await waitFor(() => expect(screen.getByTestId('tickets-list')).toBeTruthy());
    expect(router.state.location.search).toMatchObject({ ticket: 'T-5' });
    expect(openedNumber()).toBe('T-5');
  });
});

describe('a left line that became a ticket', () => {
  const line: LeftInTicket = { line: 'L1', text: 'the empty cart', by: null, settledBy: 'agent', about: 'empty state', heading: 'left-out', alsoLeftBy: 0, settled: { kind: 'by-ticket', settledAt: '2026-12-28T05:30:00.000Z', ticket: 'T-8' } };
  const settledLine = () => screen.findByTestId('ticket-settled-L1');
  const became = ko.tickets.became.replace('{ticket}', 'T-8');

  it.each([
    ['opens the ticket while the list has it', { rows: [rowOf('T-8')], older: [] }, true],
    ['opens a finished one the list leaves out', { rows: [], older: [rowOf('T-8', { state: 'merged' })] }, true],
    ['does not offer to open one that is gone', { rows: [], older: [] }, false],
    ['does not offer to open one that is gone beside older ones', { rows: [], older: [rowOf('T-0', { state: 'merged' })] }, false],
  ])('%s, and can be undone', async (_, { rows, older }, opens) => {
    shop([rowOf('T-1'), ...rows], { older, opened: { left: [line] } });
    await show('/ko/tickets/?ticket=T-1');
    const drawn = await settledLine();
    expect(drawn.textContent).toContain(became);
    if (opens) await within(drawn).findByRole('button', { name: became });
    await waitFor(() => expect(asked.opened.includes('T-8')).toBe(rows.length === 0 && older.length > 0));
    fireEvent.click(within(drawn).getByRole('button', { name: ko.tickets.undo }));
    await waitFor(() => expect(asked.settled).toEqual(['undo T-1 L1']));
    expect(within(drawn).queryByRole('button', { name: became }) !== null).toBe(opens);
  });

  it('says that an Undo failed', async () => {
    shop([rowOf('T-1')], { settles: false, opened: { left: [line] } });
    await show('/ko/tickets/?ticket=T-1');
    fireEvent.click(within(await settledLine()).getByRole('button', { name: ko.tickets.undo }));
    expect((await within(await settledLine()).findByRole('alert')).textContent).toBe(ko.tickets.leftFailed);
  });
});

describe('the commits of a ticket', () => {
  it.each([true, false])('lead to Git where it shows their repository, which is %s', async (isShownInGit) => {
    repository.isShownInGit = isShownInGit;
    const made = [{ commit: 'c'.repeat(40), subject: 'keep the cart', madeAt: '2026-12-28T05:30:00.000Z' }];
    shop([rowOf('T-1', { state: 'merged', landedAt: '2026-12-28T06:00:00.000Z' })], { opened: { commits: { base: null, newest: made[0]!.commit, newestAt: made[0]!.madeAt, landed: 'd'.repeat(40), made } } });
    await show('/ko/tickets/?ticket=T-1');
    fireEvent.click(await screen.findByTestId('ticket-tab-history'));
    const history = await screen.findByTestId('ticket-history');
    expect(history.textContent).toContain('keep the cart');
    expect(history.textContent).toContain('cccccccc');
    expect(history.textContent).toContain('dddddddd');
    expect(within(history).queryAllByRole('link')).toHaveLength(isShownInGit ? 2 : 0);
    expect(screen.queryByTestId('ticket-see-changes') !== null).toBe(isShownInGit);
  });
});

describe('a ticket whose branch is gone', () => {
  const showGone = async (locale: 'en' | 'ja' | 'ko' | 'zh', branch: string) => {
    shop([rowOf('T-1', { state: 'gone', branch })], { opened: { commits: { base: null, newest: '0123456789abcdef', newestAt: '2026-12-28T05:30:00.000Z', landed: null, made: [] } } });
    await show(`/${locale}/tickets/?ticket=T-1`);
    return screen.findByTestId('ticket-gone');
  };

  it('copies a command in which the name of the branch runs nothing', async () => {
    expect((await showGone('ko', 'x;touch${IFS}pwned')).textContent).toContain("git branch 'x;touch${IFS}pwned' 0123456789ab");
  });

  it.each([['en', 'Delete ticket'], ['ja', 'チケットを削除'], ['ko', '티켓 지우기'], ['zh', '删除工单']] as const)('says in %s that the press deletes the ticket', async (locale, press) => {
    expect(within(await showGone(locale, 'feat/a')).getByTestId('ticket-remove').textContent).toBe(press);
  });
});

describe('a ticket that is written while the person goes to another repository', () => {
  const group: LeftGroup = { about: 'empty state', tickets: 3, lines: [{ ticket: 'T-5', line: 'L1', text: 'the empty cart' }] };
  it.each([
    ['New ticket', '?view=new', ko.tickets.make],
    ['Left again', '?view=left-again', ko.tickets.make],
  ])('from %s opens nothing there', async (_, address, name) => {
    let finish = () => {};
    shop([rowOf('T-5')], { groups: [group], written: new Promise((resolve) => { finish = resolve; }) });
    const { rerender, router } = await show(`/ko/tickets/${address}`);
    if (address.endsWith('new')) fireEvent.change(await screen.findByTestId('ticket-new-asked'), { target: { value: 'Keep the cart.' } });
    const before = router.state.location.search;
    fireEvent.click(await screen.findByRole('button', { name }));
    repository.root = '/other';
    rerender();
    await waitFor(() => expect(screen.getByTestId(address.endsWith('new') ? 'tickets-list' : 'tickets-relations')).toBeTruthy());
    await act(async () => { finish(); });
    expect(router.state.location.search).toEqual(before);
  });

  it('opens it where the person stayed', async () => {
    shop([rowOf('T-5')], { groups: [group] });
    const { router } = await show('/ko/tickets/?view=left-again');
    fireEvent.click(await screen.findByRole('button', { name: ko.tickets.make }));
    await waitFor(() => expect(router.state.location.search).toMatchObject({ ticket: 'T-9' }));
  });

  it('is not written from more words than a ticket takes, and Left again says so', async () => {
    shop([rowOf('T-5')], { groups: [group] });
    await show('/ko/tickets/?view=left-again');
    const words = await screen.findByRole('textbox', { name: ko.tickets.again.makes });
    fireEvent.change(words, { target: { value: '가'.repeat(302) } });
    expect(screen.getByRole('alert').textContent).toBe('300자까지 적을 수 있어요. 2자 넘었어요.');
    expect(screen.getByRole('button', { name: ko.tickets.make }).hasAttribute('disabled')).toBe(true);
    fireEvent.change(words, { target: { value: '가'.repeat(300) } });
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

describe('finished tickets the list only counts', () => {
  const older = ['T-3', 'T-2', 'T-1'].map((number) => rowOf(number, { state: 'merged', landedAt: '2026-01-02T09:00:00.000Z' }));
  const listed = () => screen.queryAllByTestId(/^ticket-row-/).map(({ dataset }) => dataset.testid);

  it('come at a press, page after page, and the focus stays among them', async () => {
    shop([], { older });
    await show();
    const press = await screen.findByText('예전 티켓 3장 보기');
    expect(listed()).toEqual([]);
    press.focus();
    fireEvent.click(press);
    await waitFor(() => expect(listed()).toEqual(['ticket-row-T-3', 'ticket-row-T-2']));
    fireEvent.click(screen.getByText(ko.tickets.findMore));
    await waitFor(() => expect(listed()).toHaveLength(3));
    expect(screen.queryByTestId('tickets-older-show')).toBeNull();
    await waitFor(() => expect(document.activeElement).toBe(screen.getByTestId('ticket-row-T-1')));
  });

  it('can be looked through from the search before a word is typed', async () => {
    shop([], { older });
    await show();
    fireEvent.click(await screen.findByTestId('tickets-find'));
    await waitFor(() => expect(listed()).toEqual(['ticket-row-T-3', 'ticket-row-T-2']));
  });

  it('are said to be read while the first search waits for them', async () => {
    shop([], { older, searched: new Promise(() => {}) });
    await show();
    fireEvent.click(await screen.findByTestId('tickets-find'));
    fireEvent.change(screen.getByTestId('tickets-find-words'), { target: { value: 'pay' } });
    expect(screen.getByTestId('tickets-found').textContent).toBe('');
    await waitFor(() => expect(screen.getByTestId('tickets-found').textContent).toBe(ko.tickets.findGoesOn));
  });
});

it('says of a folder without Git that tickets have no place there, and of a read that failed that it failed', async () => {
  shop([], { unread: 'no-repository' });
  const { unmount, router } = await show();
  const says = await screen.findByTestId('tickets-unread');
  expect(within(says).getByRole('heading').textContent).toBe('이 폴더에는 티켓을 둘 곳이 없어요');
  expect(says.textContent).toContain(ko.tickets.unread['no-repository']);
  fireEvent.click(within(says).getByTestId('tickets-open-git'));
  await waitFor(() => expect(router.state.location.pathname).toMatch(/^\/ko\/git\/?$/));
  unmount();
  repository.isShownInGit = false;
  const elsewhere = await show();
  await screen.findByTestId('tickets-unread');
  expect(screen.queryByTestId('tickets-open-git'), 'Git makes one only of the open folder').toBeNull();
  elsewhere.unmount();
  shop([], { unread: 'unreadable' });
  await show();
  expect(within(await screen.findByTestId('tickets-unread')).getByRole('heading').textContent).toBe(ko.tickets.unread.title);
});

describe('the first screen', () => {
  it.each([['en', 'every'], ['ja', '皆'], ['ko', '모두'], ['zh', '都会']] as const)('says in %s which file the rule goes to, and nothing of who reads it', async (locale, claim) => {
    shop([]);
    await show(`/${locale}/tickets/`);
    const says = (await screen.findByTestId('tickets-rule-text')).previousElementSibling!.textContent!;
    expect(says).toContain('AGENTS.md');
    expect(says.toLowerCase()).not.toContain(claim);
  });

  const both = ['AGENTS.md', 'CLAUDE.md'];
  it.each([
    ['ko', 'AGENTS.md와 CLAUDE.md에 더하기', 'AGENTS.md와 CLAUDE.md에 아래'],
    ['en', 'Add to AGENTS.md and CLAUDE.md', 'below to AGENTS.md and CLAUDE.md'],
    ['ja', 'AGENTS.mdとCLAUDE.mdに加える', 'AGENTS.mdとCLAUDE.mdに'],
    ['zh', '加入 AGENTS.md 和 CLAUDE.md', 'AGENTS.md 和 CLAUDE.md 中加上'],
  ])('names in %s both files the press adds to, on the press and in the sentence', async (locale, onPress, inSentence) => {
    shop([], { rule: { ...RULE, files: both } });
    await show(`/${locale}/tickets/`);
    expect((await screen.findByTestId('tickets-rule-add')).textContent).toBe(onPress);
    expect(screen.getByTestId('tickets-rule-text').previousElementSibling!.textContent).toContain(inSentence);
  });

  it('adds to the one that lacks the rule and names the one that has it', async () => {
    shop([], { rule: { ...RULE, files: ['CLAUDE.md'], havingIt: ['AGENTS.md'] } });
    await show();
    expect((await screen.findByTestId('tickets-rule-add')).textContent).toBe('CLAUDE.md에 더하기');
    expect(screen.getByTestId('tickets-rule-text').previousElementSibling!.textContent).toBe('CLAUDE.md에 아래 글을 더해요. AGENTS.md에는 이미 있어요.');
  });

  it('calls a concept the map lost by the name it was written with, not by the concept that has the name now', async () => {
    const manifest = { docs: [{ slug: 'capabilities/cart', title: 'Payment', frontmatter: {} }] } as unknown as FixedVault['manifest'];
    const lost = { kind: 'lost-concept', concept: 'capabilities/cart' } as const;
    shop([rowOf('T-2', { places: [lost] })], { opened: { mayChange: [lost], changes: { kind: 'read', total: 0, outside: null, places: [] } } });
    await show('/ko/tickets/?ticket=T-2', { manifest });
    expect((await screen.findAllByText(/지도에 없/)).length).toBeGreaterThan(0);
    expect(screen.queryByText(/Payment/)).toBeNull();
    expect(screen.getAllByText(/cart/).length).toBeGreaterThan(0);
  });

  const CONNECTED = { mcpJson: true, mcpJsonValid: true, codexConfig: false, mcpExample: false };
  it.each([
    ['a task where an agent can write one', openFolder('/shop', CONNECTED), '새 작업 시작', '/ko/work-status/?task=new'],
    ['the connection where it cannot yet', openFolder('/shop', { mcpJson: false, codexConfig: false, mcpExample: false }), 'Atlas 연결하기', '/ko/agents/?tab=mcp'],
  ])('shows the lines of a rule that is there, and leads to %s', async (_, vault, press, address) => {
    shop([], { rule: { ...RULE, files: [], havingIt: both, linesThere: 'Work begins with start_ticket.' } });
    const { router } = await show('/ko/tickets/', vault);
    expect((await screen.findByTestId('tickets-rule-says')).textContent).toBe('규칙은 이미 AGENTS.md와 CLAUDE.md에 있어요');
    expect(screen.getByTestId('tickets-rule-there').textContent).toBe('Work begins with start_ticket.');
    expect(screen.getByRole('link', { name: press }).getAttribute('href')).toBe(address);
    expect(screen.queryByTestId('tickets-rule-add')).toBeNull();
    // The second press of the double click that added the rule.
    fireEvent.click(screen.getByRole('link', { name: press }), { detail: 2 });
    await act(async () => undefined);
    expect(router.state.location.pathname).toMatch(/tickets/);
  });

  it.each([['the button on the page', 'tickets-rule-take-back'], ['the notice', null]])('takes the added rule back by %s, and offers to add it again', async (_, button) => {
    shop([]);
    let isThere = false;
    const isToldAsOwn: boolean[] = [];
    const sets = (to: boolean, did: unknown = null) => ({ offer: () => ({ shown: null }), press: () => { isThere = to; isToldAsOwn.push(wroteInApp(repository.root, Date.now())); return [{ kind: 'done', did }]; } });
    const answers = invoke.now;
    const rules = invokeOf({
      tickets_rule: () => (isThere ? { ...RULE, files: [], havingIt: RULE.files, takesBackFrom: RULE.files, linesThere: RULE.text } : RULE),
      tickets_rule_add: sets(true) as never,
      tickets_rule_take_back: sets(false, { from: RULE.files, left: [] }) as never,
    }, answers);
    invoke.now = rules;
    await show();
    for (let time = 0; time < 2; time += 1) {
      fireEvent.click(await screen.findByTestId('tickets-rule-add'));
      const undo = await screen.findByTestId('tickets-rule-take-back');
      const notice = (await screen.findByText('AGENTS.md에 규칙을 더했어요')).closest('li')!;
      fireEvent.click(button ? undo : within(notice).getByRole('button', { name: '되돌리기' }));
      expect(await screen.findByText('AGENTS.md에서 규칙을 뺐어요')).toBeTruthy();
      await waitFor(() => expect(screen.queryByText('AGENTS.md에 규칙을 더했어요'), 'the offer goes with the rule').toBeNull());
      expect(screen.queryByTestId('tickets-rule-take-back')).toBeNull();
    }
    expect(isToldAsOwn, 'no notice says that somebody else changed the files').toEqual([true, true, true, true]);
  });

  it('shows what an Undo on the notice did also after the screen was left, and names the file it left', async () => {
    shop([]);
    const both = ['AGENTS.md', 'CLAUDE.md'];
    const there = { ...RULE, files: [], havingIt: both, takesBackFrom: both, linesThere: RULE.text };
    let now: typeof RULE | typeof there = { ...RULE, files: both };
    const sets = (to: typeof now, did: unknown) => ({ offer: () => ({ shown: null }), press: () => { now = to; return [{ kind: 'done', did }]; } });
    invoke.now = invokeOf({
      tickets_rule: () => now,
      tickets_rule_add: sets(there, null) as never,
      tickets_rule_take_back: sets({ ...RULE, files: ['AGENTS.md'], havingIt: ['CLAUDE.md'] }, { from: ['AGENTS.md'], left: ['CLAUDE.md'] }) as never,
    }, invoke.now);
    await show();
    fireEvent.click(await screen.findByTestId('tickets-rule-add'));
    const notice = (await screen.findByText('AGENTS.md와 CLAUDE.md에 규칙을 더했어요')).closest('li')!;
    fireEvent.click(screen.getByTestId('tickets-first-write'));
    await waitFor(() => expect(screen.queryByTestId('tickets-empty')).toBeNull());
    fireEvent.click(await screen.findByRole('button', { name: ko.tickets.newTicket.cancel }));
    await screen.findByTestId('tickets-rule-take-back');
    fireEvent.click(within(notice).getByRole('button', { name: '되돌리기' }));
    expect(await screen.findByText(/AGENTS\.md에서 규칙을 뺐어요\. CLAUDE\.md에 더한 글은/)).toBeTruthy();
    expect(await screen.findByTestId('tickets-rule-add')).toBeTruthy();
  });

  it.each([
    ['is silent where the repository has a file that connects an agent', openFolder('/shop', CONNECTED), false],
    ['waits while those files are read', openFolder('/shop', null), false],
    ['asks for the connection where no file has it', openFolder('/shop', { mcpJson: false, codexConfig: false, mcpExample: false }), true],
    ['asks for it where the file names another server', openFolder('/shop', { ...CONNECTED, mcpJsonValid: false, mcpJsonLacksEntry: true }), true],
    ['asks for it where the connected map lies beside the repository', openFolder('/notes', CONNECTED), true],
  ])('%s', async (_, vault, asks) => {
    shop([]);
    await show('/ko/tickets/', vault);
    await screen.findByTestId('tickets-rule-add');
    const line = screen.queryByTestId('tickets-needs-atlas');
    expect(line !== null).toBe(asks);
    if (line) expect(within(line).getByRole('link', { name: '연결하기' }).getAttribute('href')).toBe('/ko/agents/?tab=mcp');
  });
});

it('asks no more to open the list than the list and its open ticket', async () => {
  shop([rowOf('T-5'), rowOf('T-4')], { groups: [{ about: 'empty state', tickets: 3, lines: [{ ticket: 'T-5', line: 'L1', text: 'the empty cart' }] }] });
  const answer = invoke.now;
  const questions: string[] = [];
  invoke.now = (command, input) => {
    questions.push(command);
    return answer(command, input);
  };
  await show();
  await screen.findByTestId('ticket-open');
  expect(questions.sort()).toEqual(['ticket_open', 'tickets_list', 'tickets_stamp', 'tickets_stamp', 'work_status_set_session_names', 'work_status_set_steps_read']);
});

describe('the tabs List and Relations', () => {
  const again = (about: string, ...tickets: string[]): LeftGroup => ({ about, tickets: tickets.length, lines: tickets.map((ticket) => ({ ticket, line: 'L1', text: `${about} of ${ticket}` })) });
  const groups = [again('Windows', 'T-5', 'T-4', 'T-3'), again('speed', 'T-4', 'T-3', 'T-2')];
  const rows = [rowOf('T-5'), rowOf('T-4'), rowOf('T-3')];
  const tab = (name: 'list' | 'relations') => screen.getByRole('tab', { name: ko.tickets.pageTabs[name] });
  const openedNumber = () => screen.queryByTestId('ticket-open')?.dataset.ticket;
  const openedGroup = () => screen.queryByTestId('tickets-left-again-ends')?.parentElement?.querySelector('h2')?.textContent;
  const openLists = async () => fireEvent.click(await screen.findByTestId('tickets-for-person'));

  it('are changed in place, and List gets back the ticket it had', async () => {
    shop(rows, { groups });
    const { router } = await show('/ko/tickets/?ticket=T-3');
    const steps = window.history.length;
    fireEvent.click(await screen.findByRole('tab', { name: '관계' }));
    await screen.findByTestId('tickets-for-person');
    expect(screen.queryByText('Windows'), 'nothing is open before a press').toBeNull();
    expect(router.state.location.search).toEqual({ tab: 'relations' });
    expect(tab('relations')).toHaveFocus();
    await openLists();
    fireEvent.click(await screen.findByText('speed'));
    await waitFor(() => expect(router.state.location.search).toEqual({ tab: 'relations', about: 'speed' }));
    expect(openedGroup()).toBe('speed');
    fireEvent.keyDown(tab('relations'), { key: 'ArrowLeft' });
    await waitFor(() => expect(openedNumber()).toBe('T-3'));
    expect(router.state.location.search).toEqual({ ticket: 'T-3' });
    expect(tab('list')).toHaveFocus();
    expect(window.history.length).toBe(steps);
  });

  it('keep the concept the list was narrowed to, and the branch a new ticket is for', async () => {
    shop(rows, { groups, about: { 'capabilities/pay': ['T-4'] } });
    const { router } = await show('/ko/tickets/?view=new&about=fix/pay&place=capabilities/pay');
    fireEvent.click(await screen.findByRole('tab', { name: '관계' }));
    await screen.findByTestId('tickets-for-person');
    expect(router.state.location.search).toEqual({ tab: 'relations', place: 'capabilities/pay' });
    fireEvent.click(tab('list'));
    await waitFor(() => expect(router.state.location.search).toEqual({ view: 'new', about: 'fix/pay', place: 'capabilities/pay' }));
  });

  it.each(['?view=left-again&about=speed', '?tab=relations&about=speed'])('open the group that %s names', async (address) => {
    shop(rows, { groups });
    const { router } = await show(`/ko/tickets/${address}`);
    await waitFor(() => expect(openedGroup()).toBe('speed'));
    expect(screen.getByRole('heading', { level: 2, name: 'speed' })).toBeTruthy();
    expect(screen.getByTestId('tickets-left-again-ends').textContent).toContain('speed of T-2');
    expect(router.state.location.href).toBe(`/ko/tickets/${address}`);
  });

  it('open what was open last, unless the address names another or it is gone', async () => {
    shop(rows, { groups });
    const first = await show('/ko/tickets/?tab=relations&about=speed');
    await waitFor(() => expect(openedGroup()).toBe('speed'));
    first.unmount();
    const named = await show('/ko/tickets/?tab=relations&about=Windows');
    await waitFor(() => expect(openedGroup()).toBe('Windows'));
    fireEvent.click(tab('list'));
    await screen.findByTestId('ticket-open');
    fireEvent.click(tab('relations'));
    await waitFor(() => expect(named.router.state.location.search).toEqual({ tab: 'relations', about: 'Windows' }));
    fireEvent.click(screen.getByTestId('tickets-relations-back'));
    await waitFor(() => expect(openedGroup()).toBeUndefined());
    named.unmount();
    const closed = await show('/ko/tickets/');
    await screen.findByText('Windows');
    expect(openedGroup(), 'the lists alone are remembered too').toBeUndefined();
    fireEvent.click(screen.getByText('speed'));
    await waitFor(() => expect(openedGroup()).toBe('speed'));
    closed.unmount();
    shop(rows, { groups: [groups[0]!] });
    await show('/ko/tickets/');
    await screen.findByText('Windows');
    expect(openedGroup(), 'it was settled meanwhile').toBeUndefined();
  });

  it('lead from a group to a ticket and Back, also where the address named neither', async () => {
    shop(rows, { groups });
    const { unmount } = await show('/ko/tickets/?tab=relations');
    await openLists();
    fireEvent.click(await screen.findByText('Windows'));
    await waitFor(() => expect(openedGroup()).toBe('Windows'));
    unmount();
    const again = await show('/ko/tickets/');
    await waitFor(() => expect(openedGroup(), 'the tab last shown, and what was open on it').toBe('Windows'));
    fireEvent.click(screen.getByRole('button', { name: 'T-4' }));
    await waitFor(() => expect(openedNumber()).toBe('T-4'));
    expect(again.router.state.location.search).toEqual({ ticket: 'T-4' });
    await waitFor(() => expect(screen.getByTestId('ticket-row-T-4')).toHaveFocus());
    act(() => again.router.history.back());
    await waitFor(() => expect(openedGroup()).toBe('Windows'));
    await waitFor(() => expect(screen.getByRole('heading', { level: 2, name: 'Windows' })).toHaveFocus());
  });

  it('are not there without a ticket, whatever the address says', async () => {
    shop([]);
    await show('/ko/tickets/?tab=relations');
    await screen.findByTestId('tickets-rule-text');
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('are not there either while the first ticket is written, which such an address leaves open', async () => {
    shop([]);
    const { router } = await show('/ko/tickets/?tab=relations');
    fireEvent.click(await screen.findByRole('button', { name: ko.tickets.first.write }));
    await waitFor(() => expect(router.state.location.search).toEqual({ view: 'new' }));
    expect(screen.getByTestId('ticket-new-asked')).toHaveFocus();
    expect(screen.queryByRole('tab')).toBeNull();
    await act(() => router.navigate({ to: '/ko/tickets/', search: { tab: 'relations' } } as never));
    expect(screen.getByTestId('ticket-new-asked')).toBeTruthy();
    expect(screen.queryByTestId('tickets-relations')).toBeNull();
  });

  it('settle a group once however often its button is pressed, and say that it is done', async () => {
    shop(rows, { groups });
    await show('/ko/tickets/?tab=relations&about=speed');
    const press = await screen.findByRole('button', { name: ko.tickets.again.noneNeeded });
    act(() => {
      press.click();
      press.click();
    });
    await screen.findByText(ko.tickets.again.settled.replace('{count, number}', '3'));
    act(() => press.click());
    expect(asked.settled, 'also of a press after the answer and before the group has gone').toEqual(['not-needed T-4 L1,T-3 L1,T-2 L1']);
  });

  it('lead to the scopes alone where nothing is left again, nor for a person', async () => {
    shop(rows);
    await show('/ko/tickets/?tab=relations');
    expect(await screen.findByText(ko.tickets.relations.picture.none)).toBeTruthy();
    expect(tab('relations').getAttribute('aria-selected')).toBe('true');
    expect(screen.getByTestId('tickets-for-person').textContent).toBe(ko.topology.outside.title);
  });
});

describe('the tickets about one concept', () => {
  const old = rowOf('T-1', { state: 'merged', agentNow: 'nobody-seen', landedAt: '2026-12-01T05:00:00.000Z' });
  const rows = [rowOf('T-5'), rowOf('T-4'), rowOf('T-3')];
  const mapped = { manifest: { docs: [{ slug: 'capabilities/pay', title: 'Pay', frontmatter: {} }] } } as unknown as FixedVault;
  beforeEach(() => { held.map = { openId: 1, revision: 1, look: 0 }; });
  afterEach(() => { held.map = null; });
  const numbers = () => [...screen.getByTestId('tickets-rows').querySelectorAll('[data-testid^="ticket-row-"]')].map((row) => row.getAttribute('data-testid')!.slice('ticket-row-'.length));
  const openedNumber = () => screen.queryByTestId('ticket-open')?.dataset.ticket;

  it('stand alone in the list, finished ones too, with the first one open, and the cross brings the rest back beside the same ticket', async () => {
    shop(rows, { older: [old], about: { 'capabilities/pay': ['T-4', 'T-1'] } });
    const { router } = await show('/en/tickets/?place=capabilities/pay', mapped);
    await waitFor(() => expect(numbers()).toEqual(['T-4', 'T-1']));
    expect(openedNumber()).toBe('T-4');
    expect(asked.opened, 'no other ticket was opened on the way').not.toContain('T-5');
    expect(screen.getByTestId('tickets-place-map')).toHaveTextContent('Pay');
    expect(screen.getByTestId('tickets-place-map').getAttribute('href')).toContain('p=capabilities');
    fireEvent.click(screen.getByTestId('ticket-row-T-1'));
    await waitFor(() => expect(openedNumber()).toBe('T-1'));
    expect(router.state.location.search).toMatchObject({ place: 'capabilities/pay', ticket: 'T-1' });
    fireEvent.click(screen.getByTestId('ticket-row-T-4'));
    await waitFor(() => expect(openedNumber()).toBe('T-4'));
    fireEvent.click(screen.getByTestId('tickets-place-all'));
    await waitFor(() => expect(numbers()).toEqual(['T-5', 'T-4', 'T-3']));
    expect(openedNumber()).toBe('T-4');
    expect(router.state.location.search).toEqual({ ticket: 'T-4' });
    await waitFor(() => expect(screen.getByTestId('tickets-find')).toHaveFocus());
  });

  it('are none: the list says so, and a ticket stays open that no row marks', async () => {
    shop(rows);
    await show('/en/tickets/?place=capabilities/pay', mapped);
    expect(await screen.findByText(en.tickets.place.none)).toBeTruthy();
    expect(openedNumber()).toBe('T-5');
    expect(numbers()).toEqual([]);
  });

  it('stand first where the page has room for one thing alone, under their own name and number, until one is chosen', async () => {
    shop(rows, { older: [old], about: { 'capabilities/pay': ['T-4', 'T-1'] } });
    await show('/en/tickets/?place=capabilities/pay', mapped);
    await waitFor(() => expect(numbers()).toEqual(['T-4', 'T-1']));
    const button = screen.getByTestId('page-list-button');
    expect(button).toHaveTextContent("This concept's tickets2");
    expect(button, 'there is no ticket to go back to').toBeDisabled();
    fireEvent.click(screen.getByTestId('ticket-row-T-1'));
    await waitFor(() => expect(screen.getByTestId('page-list-button')).toHaveAttribute('aria-pressed', 'false'));
    expect(screen.getByTestId('page-list-button')).toBeEnabled();
  });

  it('that cannot be read say so, and no other ticket stands in for them', async () => {
    shop(rows, { isAboutUnread: true });
    await show('/en/tickets/?place=capabilities/pay', mapped);
    expect(await screen.findByText(en.tickets.place.failed)).toBeTruthy();
    expect(screen.queryByText(en.tickets.findFailed)).toBeNull();
    expect(screen.getByTestId('page-list-button')).toBeDisabled();
    expect(screen.getByTestId('page-list-button')).toHaveTextContent(/^This concept's tickets$/);
  });

  it('are named without a way to the map where the map does not have the concept', async () => {
    shop(rows, { about: { 'capabilities/gone': ['T-3'] } });
    await show('/en/tickets/?place=capabilities/gone', mapped);
    await waitFor(() => expect(openedNumber()).toBe('T-3'));
    expect(screen.getByTestId('tickets-place')).toHaveTextContent('gone');
    expect(screen.queryByTestId('tickets-place-map')).toBeNull();
  });
});
