import { beforeEach, describe, expect, it, vi } from 'vitest';

import { edit, session, type SessionSetting } from '@/tests/helpers/permission-ask-session';
import { HOLDS, writeRule } from '@/tests/helpers/write-rule-stand-in';

import type { AcpEvent } from '../conversation/acp-events';
import { askPermission, type PermissionAskSession } from './ask-permission';
import type { OrganizationWriteJudge } from './organization-write-judge';
import type { AcpPermissionRequest } from './permission-request';

const undo = vi.hoisted(() => ({ ready: true }));
vi.mock('@/shared/lib/agent-undo', () => ({ isUndoReady: () => undo.ready }));
vi.mock('@tauri-apps/api/core', async (importOriginal) => ({
  ...await importOriginal<typeof import('@tauri-apps/api/core')>(),
  invoke: (await import('@/tests/helpers/write-rule-stand-in')).invokeWriteRule,
}));

beforeEach(() => {
  undo.ready = true;
  writeRule.reset();
});

type Problem = { where: string; code: string; detail: string };
const judging = (refused: Problem[], setAside: Problem[] = []): OrganizationWriteJudge => ({
  text: vi.fn(async () => null),
  judge: vi.fn(async () => ({ refused, setAside })),
});
const failing: OrganizationWriteJudge = { text: vi.fn(async () => null), judge: vi.fn(async () => { throw new Error('gone'); }) };
const RULING = [{ where: 'organization/roles/x claim 1', code: 'ruling-changed', detail: '' }];
const QUOTE = [{ where: 'organization/roles/x claim 1', code: 'quote-not-in-source', detail: 'I lead' }];

const MAC_ROOT = '/Users/me/acme';
const MAC_PATH = '/Users/me/acme/organization/roles/x.md';

const applied = (events: AcpEvent[]) => events.some((event) => event.kind === 'notice' && event.text === 'applied-without-review');

interface CardCondition { name: string; setting: SessionSetting; undoReady?: boolean; ruled?: typeof writeRule.answer; undoNotice?: boolean }

/** Each way the person's setting or the undo store keeps a card for a write that would otherwise apply. */
const CARD_CONDITIONS: CardCondition[] = [
  { name: 'Ask before every write', setting: { writesWithoutCard: false } },
  { name: 'undo is not ready', setting: {}, undoReady: false, undoNotice: true },
  { name: 'plan mode', setting: { modeId: 'plan' } },
  { name: 'the rule holds the write', setting: {}, ruled: HOLDS },
  { name: 'the rule gave no answer', setting: {}, ruled: () => null },
];

describe('what others saved is set apart before a write', () => {
  it('waits for it before a file edit is allowed, and not when the edit is refused', async () => {
    const allowed = session(MAC_ROOT, judging([]));
    let settle = () => {};
    vi.mocked(allowed.value.beforeWrite).mockReturnValue(new Promise((resolve) => { settle = resolve; }));
    const answered = vi.fn();
    const asking = askPermission(edit(MAC_PATH), allowed.value).then(answered);
    await vi.waitFor(() => expect(allowed.value.beforeWrite).toHaveBeenCalledTimes(1));
    expect(answered).not.toHaveBeenCalled();
    settle();
    await asking;
    expect(answered).toHaveBeenCalledWith('allow');

    const stopped = session(MAC_ROOT, judging([]));
    vi.mocked(stopped.value.beforeWrite).mockReturnValue(new Promise(() => {}));
    const stopping = askPermission(edit(MAC_PATH), stopped.value);
    await vi.waitFor(() => expect(stopped.value.beforeWrite).toHaveBeenCalledTimes(1));
    stopped.value.pendingResolverRef.current?.(null);
    expect(await stopping).toBeNull();

    const refused = session(MAC_ROOT, judging(RULING));
    expect(await askPermission(edit(MAC_PATH), refused.value)).toBeNull();
    expect(refused.value.beforeWrite).not.toHaveBeenCalled();
  });
});

describe('Ask before every write switched on while a write is on its way', () => {
  const PATH = `${MAC_ROOT}/wiki/a.md`;
  const cards = async (setting: SessionSetting, during: (switchOn: () => void, value: PermissionAskSession) => void) => {
    const { value, events, pending } = session(MAC_ROOT, null, setting);
    during(() => { setting.writesWithoutCard = false; }, value);
    const answer = askPermission(edit(PATH), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(applied(events)).toBe(false);
    pending[0].resolve('allow');
    expect(await answer).toBe('allow');
    expect(applied(events)).toBe(false);
    expect(pending).toHaveLength(1);
  };

  it('shows the card when it is on by the time the rule has answered', async () => {
    await cards({}, (switchOn) => {
      const { answer } = writeRule;
      writeRule.answer = async (asked) => { const verdict = await answer(asked); switchOn(); return verdict; };
    });
  });

  it('shows the card when it is on by the time what others saved is set apart', async () => {
    await cards({}, (switchOn, value) => { vi.mocked(value.beforeWrite).mockImplementationOnce(async () => switchOn()); });
  });
});

describe('a write asked about a second time', () => {
  it('is answered, sent, told and counted once, however often its card is pressed', async () => {
    const { value, events, pending, turn } = session(MAC_ROOT, null, {});
    value.mcpServers = [{ name: 'atlas-vault' }];
    let switchedOn = false;
    value.writesWithoutCardNow = () => !switchedOn;
    vi.mocked(value.beforeWrite).mockImplementationOnce(async () => { switchedOn = true; });
    const receipts = vi.fn();
    const allowed = vi.fn();
    Object.assign(value, { emitWorkReceipt: receipts, noteAllowed: allowed });
    const removal: AcpPermissionRequest = {
      ...edit(`${MAC_ROOT}/capabilities/old.md`), requestId: 7, sessionId: 's-1', toolName: 'mcp__atlas-vault__delete_concept', toolKind: 'other', filePath: null,
      reviewKind: 'ontology-write', rawInput: { slug: 'capabilities/old', confirm: true },
    };
    const answers = vi.fn();
    const asking = askPermission(removal, value).then(answers);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect([receipts.mock.calls.length, allowed.mock.calls.length, turn.removedConcepts, events]).toEqual([0, 0, [], []]);

    pending[0].resolve('allow');
    pending[0].resolve('reject');
    pending[0].resolve('allow');
    await asking;
    expect(answers.mock.calls).toEqual([['allow']]);
    expect(pending).toHaveLength(1);
    expect(allowed).toHaveBeenCalledTimes(1);
    expect(receipts.mock.calls.map(([receipt]) => [receipt.decision, receipt.appliedWithoutReview ?? false])).toEqual([['allowed', false]]);
    // A person allowed it on its own card, so it is neither told as unreviewed nor spends the budget.
    expect([turn.removedConcepts, events]).toEqual([[], []]);
  });

  it('counts a removal that went unasked once', async () => {
    const { value, events, turn } = session(MAC_ROOT, null, {});
    value.mcpServers = [{ name: 'atlas-vault' }];
    const removal: AcpPermissionRequest = {
      ...edit(''), requestId: 8, sessionId: 's-1', toolName: 'mcp__atlas-vault__delete_concept', toolKind: 'other', filePath: null,
      reviewKind: 'ontology-write', rawInput: { slug: 'capabilities/old', confirm: true },
    };
    expect(await askPermission(removal, value)).toBe('allow');
    expect(turn.removedConcepts).toEqual(['capabilities/old']);
    expect(events).toHaveLength(1);
  });
});

describe('a use of the hand', () => {
  const use: AcpPermissionRequest = {
    ...edit(''), requestId: 9, sessionId: 's-1', toolName: 'mcp__atlas-hand__press', toolKind: 'other', filePath: null, rawInput: { app: 'Calendar' },
  };

  it('goes without a card or a restore point where what it does may, and says nothing as if a file were written', async () => {
    undo.ready = false;
    writeRule.answer = () => ({ kind: 'uses-hand' });
    const { value, events, pending } = session(MAC_ROOT, null, {});
    expect(await askPermission(use, value)).toBe('allow');
    expect([events, pending]).toEqual([[], []]);
  });

  it('asks where every write does, without speaking of a restore point', async () => {
    undo.ready = false;
    writeRule.answer = () => ({ kind: 'uses-hand' });
    const { value, events, pending } = session(MAC_ROOT, null, { writesWithoutCard: false });
    const answer = askPermission(use, value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    pending[0].resolve('reject');
    await answer;
    expect(events).toEqual([]);
  });

  it('is refused in a turn that only reads, and the chat says that is why', async () => {
    writeRule.answer = () => ({ kind: 'refuses-hand' });
    const { value, events, pending } = session(MAC_ROOT, null, {});
    expect(await askPermission(use, value)).toBeNull();
    expect(events).toEqual([expect.objectContaining({ kind: 'notice', text: 'auto-refused', detail: 'mcp__atlas-hand__press', because: { heldBack: 'reads-only' } })]);
    expect(pending).toEqual([]);
  });
});

describe('a document that fits the shape is then any other vault Markdown write', () => {
  it('applies without a card, said as any write applied without review, when writes may and undo is ready', async () => {
    const { value, events, pending } = session(MAC_ROOT, judging([]));
    expect(await askPermission(edit(MAC_PATH), value)).toBe('allow');
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'applied-without-review', detail: 'organization/roles/x.md' }));
    expect(events.some((event) => event.kind === 'notice' && event.text === 'auto-allowed')).toBe(false);
    expect(pending).toHaveLength(0);
  });

  it.each(CARD_CONDITIONS)('shows the card when $name', async ({ setting, undoReady = true, ruled = writeRule.answer, undoNotice = false }) => {
    undo.ready = undoReady;
    writeRule.answer = ruled;
    const { value, events, pending } = session(MAC_ROOT, judging([]), setting);
    void askPermission(edit(MAC_PATH), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(applied(events)).toBe(false);
    expect(events.some((event) => event.kind === 'notice' && event.text === 'undo-not-ready')).toBe(undoNotice);
  });

  it.each(CARD_CONDITIONS)('still refuses a document with a problem when $name', async ({ setting, undoReady = true, ruled = writeRule.answer }) => {
    undo.ready = undoReady;
    writeRule.answer = ruled;
    const { value, events, pending } = session(MAC_ROOT, judging(RULING), setting);
    expect(await askPermission(edit(MAC_PATH), value)).toBeNull();
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'auto-refused', detail: 'organization/roles/x.md', because: { problems: RULING } }));
    expect(pending).toHaveLength(0);
  });

  it('applies a document whose problems the crate only sets aside, as any fitting write', async () => {
    const { value, events, pending } = session(MAC_ROOT, judging([], QUOTE));
    expect(await askPermission(edit(MAC_PATH), value)).toBe('allow');
    expect(applied(events)).toBe(true);
    expect(events.some((event) => event.kind === 'notice' && event.text === 'auto-refused')).toBe(false);
    expect(pending).toHaveLength(0);
  });

  it('never lets a screen\'s own note apply a fitting document unasked', async () => {
    const { value, pending } = session(MAC_ROOT, judging([]), { writesWithoutCard: false });
    value.autoDecideRef.current = () => 'organization/roles/x.md';
    void askPermission(edit(MAC_PATH), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
  });
});

describe.each([
  { system: 'macOS', root: MAC_ROOT, path: MAC_PATH },
  { system: 'Windows', root: 'C:\\acme\\', path: 'C:\\acme\\organization\\roles\\x.md' },
])('every session judges an organization document before any card ($system)', ({ root, path }) => {
  it('refuses a write the crate finds a problem in, with the problem, and shows no card', async () => {
    const { value, events, pending } = session(root, judging(RULING));
    expect(await askPermission(edit(path), value)).toBeNull();
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'auto-refused', detail: 'organization/roles/x.md', because: { problems: RULING } }));
    expect(pending).toHaveLength(0);
  });

  it('shows the card when the judge fails or is absent, never applying the write unseen', async () => {
    for (const judge of [failing, null]) {
      const { value, events, pending } = session(root, judge);
      void askPermission(edit(path), value);
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      expect(applied(events)).toBe(false);
    }
  });
});

describe('the judge is not passed by a change of letter case', () => {
  it('judges Organization/roles/x.md as the same folder', async () => {
    const judge = judging(RULING);
    const { value } = session(MAC_ROOT, judge);
    expect(await askPermission(edit('/Users/me/acme/Organization/roles/x.md'), value)).toBeNull();
    expect(judge.judge).toHaveBeenCalledWith(MAC_ROOT, 'Organization/roles/x.md', 'the whole document');
  });

  it('leaves any other vault file to the write rules', async () => {
    const judge = judging(RULING);
    const { value, events } = session(MAC_ROOT, judge);
    expect(await askPermission(edit('/Users/me/acme/wiki/a.md'), value)).toBe('allow');
    expect(judge.judge).not.toHaveBeenCalled();
    expect(applied(events)).toBe(true);
  });
});

describe('a page the screen found fitting', () => {
  const PAGE = '/Users/me/acme/wiki/a.md';

  it('applies where any vault Markdown write would, and the notice names the page as checked', async () => {
    const { value, events, pending } = session(MAC_ROOT, null);
    value.autoDecideRef.current = async () => ({ fits: 'wiki/a.md' });
    expect(await askPermission(edit(PAGE), value)).toBe('allow');
    expect(events).toEqual([expect.objectContaining({ kind: 'notice', text: 'auto-allowed', detail: 'wiki/a.md' })]);
    expect(pending).toHaveLength(0);
  });

  it.each<CardCondition & { placed?: typeof writeRule.placed }>([
    ...CARD_CONDITIONS,
    { name: 'Rust places the file outside the folder', setting: {}, placed: 'elsewhere' },
  ])('shows the card when $name', async ({ setting, undoReady = true, ruled = writeRule.answer, placed = 'in-vault' }) => {
    undo.ready = undoReady;
    Object.assign(writeRule, { answer: ruled, placed });
    const { value, events, pending } = session(MAC_ROOT, null, setting);
    value.autoDecideRef.current = () => ({ fits: 'wiki/a.md' });
    void askPermission(edit(PAGE), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(events.some((event) => event.kind === 'notice' && event.text === 'auto-allowed')).toBe(false);
  });
});

describe('a screen rule that fails', () => {
  it.each([
    ['throws', () => { throw new Error('gone'); }],
    ['rejects', () => Promise.reject(new Error('gone'))],
  ])('keeps the card for a write that would otherwise apply when it %s', async (_how, rule) => {
    const { value, events, pending } = session(MAC_ROOT, judging([]));
    value.autoDecideRef.current = rule;
    void askPermission(edit('/Users/me/acme/wiki/a.md'), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(applied(events)).toBe(false);
  });
});

describe('an edit inside a fix worktree (decision ba95a928)', () => {
  const WORKTREE = '/Users/me/Library/Application Support/atlas/fix-worktrees/acme-1a2b3c4d/fix-focus-later-x';
  const fixEdit = () => edit(`${WORKTREE}/src/a.ts`);
  beforeEach(() => { writeRule.placed = 'fix-worktree'; });

  it('applies without a card and without a restore point: deleting the worktree undoes it', async () => {
    undo.ready = false;
    const { value, events, pending } = session(WORKTREE, null);
    expect(await askPermission(fixEdit(), value)).toBe('allow');
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'applied-without-review', detail: 'a.ts' }));
    expect(pending).toHaveLength(0);
  });

  it.each([
    { name: 'Ask before every write', setting: { writesWithoutCard: false } },
    { name: 'plan mode', setting: { modeId: 'plan' } },
  ])('shows the card under $name', async ({ setting }) => {
    const { value, events, pending } = session(WORKTREE, null, setting);
    void askPermission(fixEdit(), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(applied(events)).toBe(false);
  });

  it('tells the rule every file the request lists, so a second one can hold it', async () => {
    const { value, pending } = session(WORKTREE, null);
    const listed = [`${WORKTREE}/src/a.ts`, '/Users/me/acme/src/a.ts'];
    writeRule.answer = HOLDS;
    void askPermission({ ...fixEdit(), statedPaths: listed }, value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(writeRule.asked.map((asked) => asked.listed)).toEqual([listed]);
  });
});
