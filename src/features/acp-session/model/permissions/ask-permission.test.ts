import { describe, expect, it, vi } from 'vitest';

import type { AcpEvent } from '../conversation/acp-events';
import type { ActiveTurn } from '../turns/acp-turn';
import { askPermission, type PendingPermission, type PermissionAskSession } from './ask-permission';
import type { OrganizationWriteJudge } from './organization-write-judge';
import type { AcpPermissionRequest } from './permission-request';

vi.mock('@/shared/lib/agent-undo', () => ({ isTrackedByUndo: async () => true, isUndoReady: () => true }));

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

/** A session with a turn running, writes applying without a card, and no caller rule at all. */
function session(vaultRoot: string, organizationJudge: OrganizationWriteJudge | null) {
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
    choicesRef: ref({ currentModeId: null } as never),
    autoDecideRef: ref(undefined),
    organizationJudge,
    approvedReceiptsRef: ref(new Map()),
    pendingResolverRef: ref(null),
    permissionDecisionTimerRef: ref(null),
    openAsksRef: ref(0),
    askChainRef: ref(Promise.resolve()),
    setPending: (next) => { if (next && typeof next !== 'function') pending.push(next); },
    writesWithoutCardNow: () => true,
    emitWorkReceipt: () => {},
    push: (event) => { events.push(event); },
    setApprovedOntologyWriteTracked: () => {},
  };
  return { value, events, pending };
}

const judging = (problems: Array<{ where: string; code: string; detail: string }>): OrganizationWriteJudge => ({
  text: vi.fn(async () => null),
  judge: vi.fn(async () => problems),
});
const failing: OrganizationWriteJudge = { text: vi.fn(async () => null), judge: vi.fn(async () => { throw new Error('gone'); }) };
const QUOTE = [{ where: 'organization/roles/x claim 1', code: 'quote-not-in-source', detail: 'I lead' }];

describe.each([
  { system: 'macOS', root: '/Users/me/acme', path: '/Users/me/acme/organization/roles/x.md' },
  { system: 'Windows', root: 'C:\\acme\\', path: 'C:\\acme\\organization\\roles\\x.md' },
])('every session judges an organization document before any card ($system)', ({ root, path }) => {
  it('refuses a write the crate finds a problem in, with the sentence, and shows no card', async () => {
    const { value, events, pending } = session(root, judging(QUOTE));
    expect(await askPermission(edit(path), value)).toBeNull();
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'auto-refused', detail: expect.stringContaining('the quote is not in its source word for word') }));
    expect(pending).toHaveLength(0);
  });

  it('allows a write the crate finds nothing in, with its path as the note', async () => {
    const { value, events } = session(root, judging([]));
    expect(await askPermission(edit(path), value)).toBe('allow');
    expect(events).toContainEqual(expect.objectContaining({ kind: 'notice', text: 'auto-allowed', detail: 'organization/roles/x.md' }));
  });

  it('shows the card when the judge fails or is absent, never applying the write unseen', async () => {
    for (const judge of [failing, null]) {
      const { value, events, pending } = session(root, judge);
      void askPermission(edit(path), value);
      await vi.waitFor(() => expect(pending).toHaveLength(1));
      expect(events.some((event) => event.kind === 'notice' && event.text === 'applied-without-review')).toBe(false);
    }
  });
});

describe('the judge is not passed by a change of letter case', () => {
  it('judges Organization/roles/x.md as the same folder', async () => {
    const judge = judging(QUOTE);
    const { value } = session('/Users/me/acme', judge);
    expect(await askPermission(edit('/Users/me/acme/Organization/roles/x.md'), value)).toBeNull();
    expect(judge.judge).toHaveBeenCalledWith('/Users/me/acme', 'Organization/roles/x.md', 'the whole document');
  });

  it('leaves any other vault file to the write rules', async () => {
    const judge = judging(QUOTE);
    const { value, events } = session('/Users/me/acme', judge);
    expect(await askPermission(edit('/Users/me/acme/wiki/a.md'), value)).toBe('allow');
    expect(judge.judge).not.toHaveBeenCalled();
    expect(events).toContainEqual(expect.objectContaining({ text: 'applied-without-review' }));
  });
});
