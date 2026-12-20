import { beforeEach, describe, expect, it, vi } from 'vitest';

import type { AcpEvent } from '../conversation/acp-events';
import type { ActiveTurn } from '../turns/acp-turn';
import { askPermission, FIX_SHELL_CHECK_MS, type PendingPermission, type PermissionAskSession } from './ask-permission';
import type { OrganizationWriteJudge } from './organization-write-judge';
import type { AcpPermissionRequest } from './permission-request';
import { terminalCard } from './terminal-card';

const undo = vi.hoisted(() => ({ ready: true, tracked: true }));
vi.mock('@/shared/lib/agent-undo', () => ({ isTrackedByUndo: async () => undo.tracked, isUndoReady: () => undo.ready }));

beforeEach(() => {
  undo.ready = true;
  undo.tracked = true;
});

const OPTIONS = [
  { optionId: 'allow', kind: 'allow_once', name: 'Yes' },
  { optionId: 'reject', kind: 'reject_once', name: 'No' },
];

function edit(filePath: string): AcpPermissionRequest {
  return {
    title: 'Write',
    toolCallId: 'call-1',
    toolName: 'Write',
    toolKind: 'edit',
    filePath,
    rawInput: { file_path: filePath, content: 'the whole document' },
    reviewKind: 'permission',
    pathVerdict: 'allow-inside-vault',
    options: OPTIONS,
  };
}

const ref = <Value,>(current: Value) => ({ current });

interface SessionSetting {
  /** False is the person's "Ask before every write". */
  writesWithoutCard?: boolean;
  modeId?: string | null;
}

/** A session with a turn running and no caller rule at all; by default writes may apply without a card. */
function session(vaultRoot: string, organizationJudge: OrganizationWriteJudge | null, setting: SessionSetting = {}) {
  const events: AcpEvent[] = [];
  const pending: PendingPermission[] = [];
  const turn = {
    start: { sessionId: 's-1', vaultRoot, userEventId: 'u-1', text: 'Tidy the folder.' },
    observer: null, cancelRequested: false, taskBaseline: null, investigation: false, readOnly: false,
    outlivesScreen: false, stopping: false, removedConcepts: [], removalsAllowed: false, undoNoticeShown: false,
  } as unknown as ActiveTurn;
  const value: PermissionAskSession = {
    runtimeId: 'claude-acp',
    vaultRoot,
    mcpServers: [],
    approvalSettleMs: 0,
    generationRef: ref(1),
    statusRef: ref('ready' as never),
    activeTurnRef: ref(turn),
    sessionIdRef: ref('s-1'),
    latestUserRequestRef: ref('Tidy the folder.'),
    choicesRef: ref({ currentModeId: setting.modeId ?? null } as never),
    autoDecideRef: ref(undefined),
    organizationJudge,
    approvedReceiptsRef: ref(new Map()),
    pendingResolverRef: ref(null),
    permissionDecisionTimerRef: ref(null),
    openAsksRef: ref(0),
    askChainRef: ref(Promise.resolve()),
    setPending: (next) => { if (next && typeof next !== 'function') pending.push(next); },
    writesWithoutCardNow: () => setting.writesWithoutCard ?? true,
    emitWorkReceipt: () => {},
    push: (event) => { events.push(event); },
    setApprovedOntologyWriteTracked: () => {},
  };
  return { value, events, pending };
}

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

/** Each way the person's setting or the undo store keeps a card for a write that would otherwise apply. */
const CARD_CONDITIONS: Array<{ name: string; setting: SessionSetting; undoReady?: boolean; tracked?: boolean; undoNotice?: boolean }> = [
  { name: 'Ask before every write', setting: { writesWithoutCard: false } },
  { name: 'undo is not ready', setting: {}, undoReady: false, undoNotice: true },
  { name: 'plan mode', setting: { modeId: 'plan' } },
  { name: 'the undo store does not copy the file', setting: {}, tracked: false },
];

describe('a document that fits the shape is then any other vault Markdown write', () => {
  it('applies without a card, said as any write applied without review, when writes may and undo is ready', async () => {
    const { value, events, pending } = session(MAC_ROOT, judging([]));
    expect(await askPermission(edit(MAC_PATH), value)).toBe('allow');
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'applied-without-review', detail: 'organization/roles/x.md' }));
    expect(events.some((event) => event.kind === 'notice' && event.text === 'auto-allowed')).toBe(false);
    expect(pending).toHaveLength(0);
  });

  it.each(CARD_CONDITIONS)('shows the card when $name', async ({ setting, undoReady = true, tracked = true, undoNotice = false }) => {
    undo.ready = undoReady;
    undo.tracked = tracked;
    const { value, events, pending } = session(MAC_ROOT, judging([]), setting);
    void askPermission(edit(MAC_PATH), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(applied(events)).toBe(false);
    expect(events.some((event) => event.kind === 'notice' && event.text === 'undo-not-ready')).toBe(undoNotice);
  });

  it.each(CARD_CONDITIONS)('still refuses a document with a problem when $name', async ({ setting, undoReady = true, tracked = true }) => {
    undo.ready = undoReady;
    undo.tracked = tracked;
    const { value, events, pending } = session(MAC_ROOT, judging(RULING), setting);
    expect(await askPermission(edit(MAC_PATH), value)).toBeNull();
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'auto-refused', detail: expect.stringContaining('do not add or remove ruled_out') }));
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
  it('refuses a write the crate finds a problem in, with the sentence, and shows no card', async () => {
    const { value, events, pending } = session(root, judging(RULING));
    expect(await askPermission(edit(path), value)).toBeNull();
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'auto-refused', detail: expect.stringContaining('do not add or remove ruled_out') }));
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

describe('an edit inside a fix worktree (decision ba95a928)', () => {
  const WORKTREE = '/Users/me/Library/Application Support/atlas/fix-worktrees/acme-1a2b3c4d/fix-focus-later-x';
  const fixEdit = (filePath = `${WORKTREE}/src/a.ts`): AcpPermissionRequest => ({
    ...edit(filePath),
    pathVerdict: 'allow-inside-fix-worktree',
  });

  it('applies without a card and without a restore point: deleting the worktree undoes it', async () => {
    undo.ready = false;
    undo.tracked = false;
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

  it('shows the card when the request names a second file beside the judged one', async () => {
    const { value, pending } = session(WORKTREE, null);
    void askPermission({ ...fixEdit(), statedPaths: [`${WORKTREE}/src/a.ts`, '/Users/me/acme/src/a.ts'] }, value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
  });

  it('leaves the same edit judged by any other verdict to the vault rules', async () => {
    const { value, events, pending } = session(WORKTREE, null);
    void askPermission({ ...fixEdit(), pathVerdict: 'ask' }, value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(applied(events)).toBe(false);
  });

  const fixCommand = (marked = true): AcpPermissionRequest => ({
    title: 'run_in_fix_worktree',
    toolCallId: 'call-2',
    toolName: 'mcp__atlas-vault__run_in_fix_worktree',
    toolKind: 'other',
    filePath: null,
    rawInput: { command: 'pnpm vitest run src/a.test.ts' },
    reviewKind: 'permission',
    pathVerdict: 'ask',
    options: OPTIONS,
    ...(marked ? { fixCommand: true as const } : {}),
  });

  it('runs the fix command tool without a card', async () => {
    const { value, pending } = session(WORKTREE, null);
    expect(await askPermission(fixCommand(), value)).toBe('allow');
    expect(pending).toHaveLength(0);
  });

  it.each([
    { name: 'Ask before every write', setting: { writesWithoutCard: false } },
    { name: 'plan mode', setting: { modeId: 'plan' } },
  ])('shows the card for the fix command tool under $name', async ({ setting }) => {
    const { value, pending } = session(WORKTREE, null, setting);
    void askPermission(fixCommand(), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
  });

  it('shows the card for the same tool name the client did not mark as a fix session\'s', async () => {
    const { value, pending } = session(WORKTREE, null);
    void askPermission(fixCommand(false), value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
  });

  it('never lets a standing rule answer a command the sandbox refused', async () => {
    const { value, events, pending } = session(WORKTREE, null);
    value.autoDecideRef.current = () => 'a standing note';
    const card = terminalCard(9, 'agent-1', { command: 'git', args: ['push'], cwd: WORKTREE });
    void askPermission(card, value);
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    expect(events.some((event) => event.kind === 'notice' && event.text === 'auto-allowed')).toBe(false);
  });
});

describe('the agent\'s own shell command in a fix session (review r4)', () => {
  const WORKTREE = '/Users/me/Library/Application Support/atlas/fix-worktrees/acme-1a2b3c4d/fix-focus-later-x';
  const shell: AcpPermissionRequest = {
    title: 'git commit -am fix',
    toolCallId: 'call-3',
    toolName: 'Bash',
    toolKind: 'execute',
    filePath: null,
    rawInput: { command: 'git commit -am fix' },
    reviewKind: 'permission',
    pathVerdict: 'ask',
    options: OPTIONS,
  };
  const untrusted = (events: AcpEvent[]) => events.some((event) => event.kind === 'notice' && event.text === 'fix-untrusted');

  /** Allows the card the person sees, once it shows. */
  async function allowCard(pending: PendingPermission[]) {
    await vi.waitFor(() => expect(pending).toHaveLength(1));
    pending[0]?.resolve('allow');
  }

  it('reaches the agent once Rust says the fix may still run anything', async () => {
    const { value, events, pending } = session(WORKTREE, null);
    const check = vi.fn(async () => null);
    value.fixShellCheck = check;
    const answered = askPermission(shell, value);
    await allowCard(pending);
    expect(await answered).toBe('allow');
    expect(check).toHaveBeenCalledOnce();
    expect(untrusted(events)).toBe(false);
  });

  it('is refused, with the lens\'s line, when Rust no longer trusts the fix', async () => {
    const { value, events, pending } = session(WORKTREE, null);
    value.fixShellCheck = async () => 'Atlas no longer runs anything in this fix';
    const answered = askPermission(shell, value);
    await allowCard(pending);
    expect(await answered).toBe('reject');
    expect(untrusted(events)).toBe(true);
  });

  it.each([
    { name: 'the check fails', check: async () => { throw new Error('bridge gone'); } },
    { name: 'the check never answers', check: () => new Promise<string | null>(() => {}) },
  ])('is refused when $name', async ({ check }) => {
    vi.useFakeTimers();
    try {
      const { value, events, pending } = session(WORKTREE, null);
      value.fixShellCheck = check;
      const answered = askPermission(shell, value);
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      pending[0]?.resolve('allow');
      await vi.advanceTimersByTimeAsync(FIX_SHELL_CHECK_MS);
      expect(await answered).toBe('reject');
      expect(untrusted(events)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it('offers no standing yes in a fix session, so every later command asks and is checked (review r5)', async () => {
    const always = { optionId: 'always', kind: 'allow_always', name: 'Always' };
    const fix = session(WORKTREE, null);
    fix.value.fixShellCheck = async () => null;
    void askPermission({ ...shell, options: [...OPTIONS, always] }, fix.value);
    await vi.waitFor(() => expect(fix.pending).toHaveLength(1));
    expect(fix.pending[0]?.request.options.map((option) => option.kind)).toEqual(['allow_once', 'reject_once']);

    const plain = session(WORKTREE, null);
    void askPermission({ ...shell, options: [...OPTIONS, always] }, plain.value);
    await vi.waitFor(() => expect(plain.pending).toHaveLength(1));
    expect(plain.pending[0]?.request.options).toContainEqual(always);
  });

  it('asks nothing of Rust for a refusal, or outside a fix session', async () => {
    const refused = session(WORKTREE, null);
    const check = vi.fn(async () => 'never asked');
    refused.value.fixShellCheck = check;
    const answered = askPermission(shell, refused.value);
    await vi.waitFor(() => expect(refused.pending).toHaveLength(1));
    refused.pending[0]?.resolve('reject');
    expect(await answered).toBe('reject');
    expect(check).not.toHaveBeenCalled();

    const plain = session(WORKTREE, null);
    const alsoAnswered = askPermission(shell, plain.value);
    await allowCard(plain.pending);
    expect(await alsoAnswered).toBe('allow');
  });
});
