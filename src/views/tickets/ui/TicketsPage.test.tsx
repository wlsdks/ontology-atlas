import { act, fireEvent, screen, within } from '@testing-library/react';
import { toast } from 'sonner';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import en from '../../../../messages/en.json';
import ja from '../../../../messages/ja.json';
import ko from '../../../../messages/ko.json';
import zh from '../../../../messages/zh.json';
import type { OpenedTicket, TicketRow, TicketsRuleOutput, TicketsUnread } from '@/shared/contract/tickets';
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

const repository = vi.hoisted(() => ({ root: '/shop' }));
vi.mock('../model/use-ticket-repository', () => ({ useTicketRepository: () => ({ root: repository.root, goneProject: null, attempt: 0, readAgain: () => undefined }) }));

const LANGUAGES = { en, ja, ko, zh };
const RULE: Extract<TicketsRuleOutput, { kind: 'read' }> = { kind: 'read', files: ['AGENTS.md'], havingIt: [], isNew: false, text: 'Write a ticket first.', seen: 'x' };
const closed = { kind: 'closed', closedAt: '2026-12-28T05:52:00.000Z', left: 0 } as const;

/** Goes on from test to test, so that no answer of an earlier one still stands. */
let stamp = 0;

/** One repository's tickets as Rust keeps them: a removed one is gone from the list until it is put back. */
function shop(rows: TicketRow[], { rule = RULE, unread = null, opened = {} }: { rule?: TicketsRuleOutput; unread?: TicketsUnread | null; opened?: Partial<OpenedTicket> } = {}) {
  stamp += 1;
  const removed = new Set<string>();
  const listed = () => rows.filter(({ number }) => !removed.has(number));
  invoke.now = invokeOf({
    tickets_stamp: () => ({ stamp: `${stamp}` }),
    tickets_list: () => (unread ? { kind: 'unread', why: unread } : { kind: 'read', rows: listed().map((row) => ({ kind: 'ticket', row })), keeps: { groups: [] }, withoutTicket: [], older: 0, isStillReading: false, map: 'not-asked', stamp: `${stamp}` }),
    ticket_open: ({ number }) => {
      const row = listed().find((each) => each.number === number);
      return row ? { kind: 'open', ticket: openedOf({ row, asked: row.title, ...opened }) } : { kind: 'gone' };
    },
    tickets_rule: () => rule,
    ticket_remove: {
      offer: ({ number, how }) => {
        if (how === 'remove') removed.add(number);
        else removed.delete(number);
        stamp += 1;
        return { shown: null };
      },
      press: () => [{ kind: 'done', did: null }],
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
  clearArrivalMemory();
  // A notice outlives the page that gave it, also from test to test.
  toast.dismiss();
});
afterEach(() => vi.restoreAllMocks());

describe('a ticket its agent closed and main does not have', () => {
  const row = rowOf('T-2', { agentNow: 'works', report: closed, outside: 3, sharesWith: ['T-1'], places: [{ kind: 'path', path: 'src/cart' }] });

  it('says so first in its row, then what has to be acted on, and the places last', async () => {
    shop([row]);
    await show();
    const drawn = await screen.findByTestId('ticket-row-T-2');
    expect(drawn.textContent).toContain('끝냄 · 머지 전, 범위 밖 파일 3, T-1 티켓과 같은 파일, src/cart');
    expect(drawn.textContent, 'no time it is going on for').not.toContain('째');
  });

  it('says so in the head of what was done, and waits for no more results', async () => {
    shop([row], { opened: { doneWhen: [{ text: 'the cart keeps', met: 'not-checked', how: null, by: null, checkedAt: null }] } });
    await show();
    const paper = await screen.findByTestId('ticket-paper');
    expect(paper.textContent).toContain('실제로 한 것');
    expect(paper.textContent).toContain('끝냄 · 머지 전');
    expect(paper.textContent).toContain(ko.tickets.resultsNever);
    expect(paper.textContent).not.toContain(ko.tickets.soFar);
  });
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

it('says of a folder without Git that tickets have no place there, and of a read that failed that it failed', async () => {
  shop([], { unread: 'no-repository' });
  const { unmount } = await show();
  const says = await screen.findByTestId('tickets-unread');
  expect(within(says).getByRole('heading').textContent).toBe('이 폴더에는 티켓을 둘 곳이 없어요');
  expect(says.textContent).toContain(ko.tickets.unread['no-repository']);
  unmount();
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
    ['ko', 'AGENTS.md와 CLAUDE.md에 더하기', 'AGENTS.md와 CLAUDE.md 끝에'],
    ['en', 'Add to AGENTS.md and CLAUDE.md', 'the end of AGENTS.md and CLAUDE.md'],
    ['ja', 'AGENTS.mdとCLAUDE.mdに加える', 'AGENTS.mdとCLAUDE.mdの最後に'],
    ['zh', '加入 AGENTS.md 和 CLAUDE.md', 'AGENTS.md 和 CLAUDE.md 末尾'],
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
    expect(screen.getByTestId('tickets-rule-text').previousElementSibling!.textContent).toBe('CLAUDE.md 끝에 아래 글을 더해요. AGENTS.md에는 이미 있어요.');
  });

  it('offers no press where every file has the rule, and names them', async () => {
    shop([], { rule: { ...RULE, files: [], havingIt: both } });
    await show();
    expect((await screen.findByTestId('tickets-rule-says')).textContent).toContain('규칙은 이미 AGENTS.md와 CLAUDE.md에 있어요');
    expect(screen.queryByTestId('tickets-rule-add')).toBeNull();
  });

  const CONNECTED = { mcpJson: true, mcpJsonValid: true, codexConfig: false, mcpExample: false };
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
