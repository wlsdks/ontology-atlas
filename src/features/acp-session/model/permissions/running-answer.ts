import type { ChatWaitAnswer } from '@/shared/lib/agent-chat/chat-wait-answer';

import type { PendingPermission } from './ask-permission';
import { permissionIntent, type PermissionIntent } from './permission-intent';
import { widestPermissionLocality, type PermissionLocality } from './permission-locality';
import type { AcpPermissionRequest } from './permission-request';
import { shellCommandOf } from './shell-command';

/** What the permission card reads a request as: the card words itself by it, and Running answers by it. */
export interface PermissionShape {
  intent: PermissionIntent;
  /** A server asking the person through the agent: the card shows the server's own sentence. */
  serverConsent: boolean;
  /** The judged path, else the agent's own list of files. */
  targetPaths: readonly string[];
  /** The paths are the agent's own list, not the one the policy judged. */
  statedOnly: boolean;
  locality: PermissionLocality;
  /** A command that names no file: where it reaches is in the command, not in a path. */
  command: boolean;
  /** A change that names no file anywhere, so where it reaches is unknown rather than outside. */
  unstatedFiles: boolean;
  /** A tool of no known kind that names no file, such as a skill: where it reaches is unknown rather than outside. */
  toolAlone: boolean;
}

export function permissionShapeOf(request: AcpPermissionRequest, vaultPath: string | null): PermissionShape {
  const intent = permissionIntent(request.toolKind);
  const serverConsent =
    typeof request.toolCallId === 'string' &&
    request.toolCallId.startsWith('elicitation-') &&
    typeof request.rawInput.serverName === 'string';
  const targetPaths = request.filePath ? [request.filePath] : request.statedPaths ?? [];
  const statedOnly = !request.filePath && targetPaths.length > 0;
  const drawnPaths = intent === 'edit' && targetPaths.length > 0
    ? (request.statedChanges ?? []).flatMap(({ path }) => path ?? [])
    : [];
  const locality = widestPermissionLocality(vaultPath, [...targetPaths, ...drawnPaths]);
  const command = intent === 'execute' && targetPaths.length === 0;
  const unstatedFiles = (intent === 'edit' || intent === 'delete')
    && targetPaths.length === 0
    && !request.mayNameFiles
    && Object.keys(request.rawInput).length === 0;
  const toolAlone = intent === 'unknown' && targetPaths.length === 0 && !request.mayNameFiles;
  return { intent, serverConsent, targetPaths, statedOnly, locality, command, unstatedFiles, toolAlone };
}

const OPEN_THERE: ChatWaitAnswer = { kind: 'openThere' };

/**
 * What Running may answer of an open request in place. Only a command whose arguments are the whole
 * request, or a read of one judged path outside the folder, and only while the request has an id,
 * offers `allow_once`, and no review holds that Allow back. Everything else, a write or a change to
 * review first of all, is answered in its conversation.
 */
export function runningAnswerOf(
  pending: PendingPermission,
  vaultRoot: string | null,
  allowDisabled: boolean,
): ChatWaitAnswer {
  const { request } = pending;
  if (request.requestId === null || request.requestId === undefined) return OPEN_THERE;
  if (!request.options.some((option) => option.kind === 'allow_once')) return OPEN_THERE;
  if (allowDisabled || request.reviewKind !== 'permission' || pending.removals) return OPEN_THERE;
  const shape = permissionShapeOf(request, vaultRoot);
  if (shape.serverConsent) return OPEN_THERE;
  if (shape.command) {
    const shell = shellCommandOf(request);
    return shell ? { kind: 'command', command: shell.command, cwd: shell.cwd } : OPEN_THERE;
  }
  if (shape.intent === 'read' && request.filePath && !shape.statedOnly && shape.locality !== 'inside-folder') {
    return { kind: 'outsideAccess', path: request.filePath };
  }
  return OPEN_THERE;
}

/** The only answers Running sends; the same words as the attention store's choices. */
export type RunningChoice = 'allow_once' | 'reject_once';

/**
 * The option a choice from Running selects: that request's own `allow_once`, or its `reject_once`,
 * else `null`, the refusal the card's Deny also sends. Never `allow_always`.
 */
export function runningOptionOf(request: AcpPermissionRequest, choice: RunningChoice): string | null {
  if (choice === 'allow_once') {
    const allowOnce = request.options.find((option) => option.kind === 'allow_once');
    if (!allowOnce) throw new Error('This request offers no single allow.');
    return allowOnce.optionId;
  }
  if (choice === 'reject_once') return request.options.find((option) => option.kind === 'reject_once')?.optionId ?? null;
  throw new Error('Running answers only allow once or deny.');
}

/**
 * Answers one open request from Running through `send`, the conversation's own answer. A request
 * that is no longer the open one, because the card answered it first, sends nothing and says so.
 */
export function runningResponder(
  pending: PendingPermission,
  { isOpen, send }: { isOpen: (pending: PendingPermission) => boolean; send: (pending: PendingPermission, optionId: string | null) => void },
): (choice: RunningChoice) => void | 'answeredThere' {
  return (choice) => {
    const optionId = runningOptionOf(pending.request, choice);
    if (!isOpen(pending)) return 'answeredThere';
    send(pending, optionId);
    return undefined;
  };
}

/** The key a conversation publishes its open request under: its session, then the request's own id. */
export function chatWaitKeyOf(request: AcpPermissionRequest, sessionId: string | null): string {
  return `${request.sessionId ?? sessionId ?? 'starting'}:${request.requestId ?? request.toolCallId ?? 'open'}`;
}
