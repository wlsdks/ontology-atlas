import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { IntlProvider } from 'use-intl';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { docsVaultAddress } from '@/entities/docs-vault';
import type { JobEntry } from '@/shared/contract/organization';

import messages from '../../../../messages/ko.json';
import { newTalk } from '../model/job-talk';
import { newCase, newWork, withOneOpen, type JobWork, type TaughtCase } from '../model/job-work';
import type { TeachFolder } from '../model/teach-folder';
import { keepSignature } from '@/shared/lib/preferences/taught-job-preference';
import type { KeepRules } from '../model/use-keep-rules';
import { JobView } from './JobView';
import { NotRead } from './teach-parts';

const navigate = vi.hoisted(() => vi.fn());
vi.mock('@tanstack/react-router', async (load) => ({ ...await load<object>(), useNavigate: () => navigate }));
vi.mock('@/shared/lib/clipboard/copy-text', () => ({ copyText: () => Promise.resolve(true) }));

const words = messages.teachAi;
const ask = (about: string) => ({ key: about.toLowerCase(), about, question: `${about}?`, disagree: [] });
const done = (id: number, asks: string[] = []): TaughtCase => ({
  ...newCase(id, `case ${id}`),
  result: { used: [], rules: [], text: `text ${id} ${asks.map((about) => `[[${about}]]`).join(' ')}`, ends: Object.fromEntries(asks.map((about) => [about.toLowerCase(), 'decide' as const])), questions: asks.map(ask), doubt: null },
});

let work: JobWork;
const listeners = new Set<() => void>();
const folder = {
  rootPath: '/shop',
  update: (_: string, next: (now: JobWork) => JobWork) => {
    work = withOneOpen(next(work));
    for (const tell of listeners) tell();
  },
} as unknown as TeachFolder;

function show(cases: TaughtCase[], more: Partial<JobWork> = {}, rules: Partial<KeepRules> = {}) {
  work = withOneOpen({ ...newWork('a', 'Quotes', 'q.md'), cases, ...more });
  const page = () => (
    <IntlProvider locale="ko" messages={messages}>
      <JobView listSeat={null} folder={folder} work={work} who="" agent={{ state: 'ready', id: 'claude-acp', name: 'Claude' } as never} rules={{ keep: vi.fn(), undo: vi.fn(), writeAgain: vi.fn(), last: null, ...rules } as unknown as KeepRules} />
    </IntlProvider>
  );
  const { rerender } = render(page());
  listeners.add(() => rerender(page()));
}
const letter = () => screen.getByTestId('teach-letter');

beforeEach(() => { Element.prototype.scrollIntoView = vi.fn(); });
afterEach(() => { listeners.clear(); cleanup(); });

it('copies, keeps the focus on the press, and goes on to the next letter until every one is copied', async () => {
  show([done(1), done(2)]);
  fireEvent.click(screen.getAllByTestId('teach-row')[0]!.querySelector('button')!);
  const copy = screen.getByTestId('teach-copy');
  copy.focus();
  await act(async () => copy.click());
  expect(document.activeElement).toBe(screen.getByTestId('teach-copy'));
  expect(copy).toHaveTextContent(words.results.copied);
  await act(async () => screen.getByTestId('teach-next').click());
  expect(letter()).toHaveAttribute('data-letter', '2');
  // The letter, not its copy: pressed again, Enter copies nothing unread.
  expect(document.activeElement).toBe(letter());
  await act(async () => screen.getByTestId('teach-copy').click());
  expect(screen.queryByTestId('teach-next')).toBeNull();
});

it('asks in the foot what the open letter waits for, and brings up the question of a pressed blank', async () => {
  show([done(1, ['Tax', 'Delivery'])]);
  const foot = () => within(screen.getByTestId('teach-ask'));
  expect(foot().getByRole('textbox', { name: 'Tax?' })).toBeInTheDocument();
  await act(async () => within(screen.getByTestId('teach-result')).getByRole('button').click());
  expect(document.activeElement).toBe(foot().getByRole('textbox', { name: 'Delivery?' }));
  expect(screen.queryByTestId('teach-copy')).toBeNull();
});

it('opens the case the arrow keys reach, and Enter goes to its letter', () => {
  show([done(1), done(2, ['Tax'])]);
  const rows = screen.getAllByTestId('teach-row').map((row) => row.querySelector('button')!);
  rows[0]!.focus();
  fireEvent.keyDown(rows[0]!, { key: 'ArrowDown' });
  expect(letter()).toHaveAttribute('data-letter', '2');
  expect(document.activeElement).toBe(rows[1]);
  fireEvent.keyDown(rows[1]!, { key: 'Enter' });
  expect(document.activeElement).toHaveAccessibleName('Tax?');
});

it('presses the Undo of the open job with the undo key, but not from a field nor for another job', () => {
  const undo = vi.fn();
  const last = { workId: 'a', rule: 1 } as KeepRules['last'];
  const command = { key: 'z', code: 'KeyZ', metaKey: true };
  show([done(1, ['Tax'])], {}, { undo, last });
  fireEvent.keyDown(screen.getByRole('textbox', { name: 'Tax?' }), command);
  expect(undo).not.toHaveBeenCalled();
  fireEvent.keyDown(document.body, command);
  expect(undo.mock.calls).toEqual([[last]]);
  cleanup();
  show([done(1)], {}, { undo, last: { ...last!, workId: 'b' } });
  fireEvent.keyDown(document.body, command);
  expect(undo).toHaveBeenCalledTimes(1);
});

it('holds no words of a rule that was only looked at', () => {
  const rule = { number: 1, about: 'Tax', question: 'Tax?', words: 'It is in.', decidedBy: 'O', typedBy: 'O', day: '2026-12-24', isJobSentence: false, replaces: null };
  show([], { rules: { jobPath: 'q.md', name: 'Quotes', rules: [rule], notRead: [] } });
  fireEvent.click(within(screen.getByTestId('teach-rule')).getByRole('button'));
  const field = within(screen.getByTestId('teach-panel')).getByRole('textbox', { name: 'Tax?' });
  expect(field).toHaveValue('It is in.');
  fireEvent.click(within(screen.getByTestId('teach-panel')).getByRole('button', { name: words.cancel }));
  expect([work.panel, work.drafts]).toEqual([null, {}]);
});

it('takes a rule no case asked for, and keeps the words when that is called off', async () => {
  const keep = vi.fn(() => Promise.resolve(null));
  keepSignature('/shop', 'Owner');
  show([], { jobPath: 'q.md', file: 'there' }, { keep });
  const press = screen.getByTestId('teach-add-rule');
  fireEvent.click(press);
  const field = () => screen.getByRole('textbox', { name: words.rules.add });
  fireEvent.change(field(), { target: { value: 'Delivery is $3' } });
  fireEvent.click(within(screen.getByTestId('teach-panel')).getByRole('button', { name: words.cancel }));
  expect(press).toHaveAttribute('aria-expanded', 'false');
  fireEvent.click(press);
  expect(field()).toHaveValue('Delivery is $3');
  await act(async () => screen.getByTestId('teach-keep').click());
  expect(keep).toHaveBeenCalledWith('a', { kind: 'add', about: words.rules.addedAbout, words: 'Delivery is $3' }, { decidedBy: 'Owner', typedBy: 'Owner' });
});

it('names the one line a file lacks, and not the whole file', () => {
  show([], { jobPath: 'organization/rules/Quotes.md', file: 'unreadable', problem: 'no-title' });
  expect(screen.getByText(words.rules.noTitle.replace('{file}', 'organization/rules/Quotes.md'))).toBeTruthy();
});

it('opens the file that cannot be read, from its job and from the list of such files', () => {
  show([], { jobPath: 'organization/rules/Quotes.md', file: 'unreadable' });
  fireEvent.click(screen.getByTestId('teach-open-file'));
  render(<IntlProvider locale="ko" messages={messages}><NotRead paths={['organization/rules/Mail.md']} /></IntlProvider>);
  fireEvent.click(screen.getByRole('button', { name: 'Mail.md 열기' }));
  expect(navigate.mock.calls).toEqual(['Quotes', 'Mail'].map((name) => [docsVaultAddress({ slug: `organization/rules/${name}` })]));
});

const rule = (number: number, about: string, text: string, isJobSentence = false): JobEntry =>
  ({ number, about, question: null, words: text, decidedBy: 'Owner', typedBy: 'Owner', day: '2026-12-24', isJobSentence, replaces: null });
const kept = (...more: JobEntry[]): Partial<JobWork> => ({ rules: { jobPath: 'q.md', name: 'Quotes', rules: [rule(1, 'Quotes', 'Write quotes', true), ...more], notRead: [] } });

describe('a job at rest', () => {
  it('shows its sentence, the field and its other rules, and no list of cases', () => {
    show([], kept(rule(2, 'Tax', 'It is in.'), rule(3, 'Delivery', 'It is $3.')));
    expect(screen.queryByTestId('teach-list')).toBeNull();
    expect(screen.getByTestId('teach-sentence')).toHaveTextContent('Write quotes');
    expect(document.activeElement).toBe(screen.getByRole('textbox', { name: words.case.received }));
    expect(screen.getAllByTestId('teach-rule').map((row) => row.textContent)).toEqual([expect.stringContaining('It is $3.'), expect.stringContaining('It is in.')]);
    expect(screen.queryByTestId('teach-find')).toBeNull();
  });

  it('says why a text was not handed over until the text changes', () => {
    show([], { ...kept(), field: 'a', failed: true, refusal: new Error('x') });
    expect(screen.getByTestId('teach-refused')).toHaveTextContent(words.case.refused);
    fireEvent.change(screen.getByRole('textbox', { name: words.case.received }), { target: { value: 'ab' } });
    expect(screen.queryByTestId('teach-refused')).toBeNull();
    expect(screen.getByTestId('teach-run')).toBeEnabled();
  });

  it('corrects its sentence in its place, and gives the focus back when that is called off', async () => {
    show([], { ...kept(), field: 'a' });
    fireEvent.click(screen.getByTestId('teach-sentence'));
    const field = within(screen.getByTestId('teach-panel')).getByRole('textbox', { name: words.wrong.question });
    expect(field).toHaveValue('Write quotes');
    expect(screen.queryByTestId('teach-sentence')).toBeNull();
    await act(async () => void fireEvent.keyDown(field, { key: 'Escape' }));
    expect(document.activeElement).toBe(screen.getByTestId('teach-sentence'));
  });

  it('takes a corrected sentence back beside it', () => {
    const undo = vi.fn();
    const last = { workId: 'a', rule: 1 } as KeepRules['last'];
    show([], kept(), { undo, last });
    fireEvent.click(screen.getByTestId('teach-undo'));
    expect(undo.mock.calls).toEqual([[last]]);
  });

  it('offers to find what the agent does not know, and says how that went', () => {
    show([], kept());
    expect(screen.getByTestId('teach-find')).toHaveTextContent(words.first.begin);
    cleanup();
    show([], { ...kept(), madeUp: true, run: { startedAt: Date.now(), caseAt: 0, downloadedMb: null, cases: [1, 2, 3, 4], queue: [] } });
    expect(screen.getByTestId('teach-stop')).toBeInTheDocument();
    expect(screen.queryByTestId('teach-find')).toBeNull();
    cleanup();
    show([], { ...kept(), madeUp: true, failed: true });
    expect(screen.getByTestId('teach-find')).toHaveTextContent(words.tryAgain);
    expect(screen.queryByTestId('teach-refused')).toBeNull();
    cleanup();
    show([], { ...kept(), madeUp: true, declined: { sentence: 'Write quotes', why: { kind: 'refused', stop: { why: 'It picks people.', instead: null } } } });
    expect(screen.getByTestId('teach-finding')).toHaveTextContent('It picks people.');
    expect(screen.queryByTestId('teach-find')).toBeNull();
    cleanup();
    show([], { ...kept(), madeUp: true, declined: { sentence: 'An older one', why: { kind: 'needs', thing: 'a table' } } });
    expect(screen.getByTestId('teach-find')).toBeInTheDocument();
  });

  it('claims nothing of rules before the file is read', () => {
    show([]);
    expect(screen.queryByTestId('teach-finding')).toBeNull();
  });

  it('gives its place to the case that was handed over, and takes no press while it goes', () => {
    show([], { ...kept(), field: 'a request' });
    act(() => folder.update('a', (now) => ({ ...now, field: '', cases: [newCase(1, 'a request')] })));
    expect(screen.getByTestId('teach-letter')).toBeInTheDocument();
    const leaving = screen.getByTestId('teach-rest');
    expect(leaving.closest('[inert]')).not.toBeNull();
    expect(within(leaving).getByRole('textbox', { name: words.case.received, hidden: true })).toHaveValue('a request');
  });
});

it('tries again beside a conversation to find what it could not', () => {
  show([], { ...kept(), madeUp: true, failed: true, talk: newTalk() });
  expect(screen.getByTestId('teach-run-failed')).toBeInTheDocument();
  expect(screen.getByRole('button', { name: words.tryAgain })).toBeInTheDocument();
});

it('says that results go with the app once a real case has one, and of no made-up case', () => {
  show([newCase(1, 'a')]);
  expect(screen.queryByTestId('teach-until-quit')).toBeNull();
  cleanup();
  show([done(1)]);
  expect(screen.getByTestId('teach-until-quit')).toHaveTextContent(words.results.untilQuit);
  cleanup();
  show([done(1)], { madeUp: true });
  expect(screen.queryByTestId('teach-until-quit')).toBeNull();
});
