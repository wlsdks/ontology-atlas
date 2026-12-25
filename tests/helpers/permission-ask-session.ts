import { vi } from 'vitest';

import type { AcpEvent } from '@/features/acp-session/model/conversation/acp-events';
import type { PendingPermission, PermissionAskSession } from '@/features/acp-session/model/permissions/ask-permission';
import type { OrganizationWriteJudge } from '@/features/acp-session/model/permissions/organization-write-judge';
import type { AcpPermissionRequest } from '@/features/acp-session/model/permissions/permission-request';
import type { ActiveTurn } from '@/features/acp-session/model/turns/acp-turn';

export const OPTIONS = [
  { optionId: 'allow', kind: 'allow_once', name: 'Yes' },
  { optionId: 'reject', kind: 'reject_once', name: 'No' },
];

export function edit(filePath: string): AcpPermissionRequest {
  return {
    title: 'Write',
    toolCallId: 'call-1',
    toolName: 'Write',
    toolKind: 'edit',
    filePath,
    rawInput: { file_path: filePath, content: 'the whole document' },
    reviewKind: 'permission',
    options: OPTIONS,
  };
}

const ref = <Value,>(current: Value) => ({ current });

export interface SessionSetting {
  /** False is the person's "Ask before every write". */
  writesWithoutCard?: boolean;
  modeId?: string | null;
}

/** A session with a turn running and no caller rule at all; by default writes may apply without a card. */
export function session(vaultRoot: string, organizationJudge: OrganizationWriteJudge | null, setting: SessionSetting = {}) {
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
    acpSessionRef: ref('acp-1'),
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
    asksEveryWriteNow: () => setting.writesWithoutCard === false,
    noteLastingAllow: () => {},
    beforeWrite: vi.fn(async () => {}),
    noteAllowed: () => {},
    emitWorkReceipt: () => {},
    push: (event) => { events.push(event); },
    setApprovedOntologyWriteTracked: () => {},
  };
  return { value, events, pending, turn };
}
