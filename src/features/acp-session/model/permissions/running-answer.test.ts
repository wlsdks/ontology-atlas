import { afterEach, describe, expect, it, vi } from 'vitest';

import { chatWaits } from '@/shared/lib/agent-chat/chat-waits';

import type { PendingPermission } from './ask-permission';
import type { AcpPermissionRequest } from './permission-request';
import { chatWaitKeyOf, permissionShapeOf, runningAnswerOf, runningResponder } from './running-answer';

const ALL_OPTIONS: AcpPermissionRequest['options'] = [
  { kind: 'allow_always', name: 'Always', optionId: 'always-1' },
  { kind: 'reject_once', name: 'Deny', optionId: 'reject-1' },
  { kind: 'allow_once', name: 'Allow once', optionId: 'allow-1' },
];

function request(extra: Partial<AcpPermissionRequest> = {}): AcpPermissionRequest {
  return {
    requestId: 7,
    sessionId: 's-1',
    title: 'pnpm test',
    toolCallId: 'tc-1',
    toolName: 'Bash',
    toolKind: 'execute',
    filePath: null,
    rawInput: { command: 'pnpm test', cwd: '/code/app' },
    reviewKind: 'permission',
    options: ALL_OPTIONS,
    ...extra,
  };
}

function pendingOf(req: AcpPermissionRequest, resolve: (optionId: string | null) => void = vi.fn()): PendingPermission {
  return { request: req, resolve };
}

const read = (filePath: string, extra: Partial<AcpPermissionRequest> = {}) =>
  request({ toolKind: 'read', toolName: 'Read', filePath, rawInput: { file_path: filePath }, ...extra });

it('is not called a change inside the folder once a diff beside it names a file outside', () => {
  const edit = (path: string) => request({ toolKind: 'edit', rawInput: {}, statedPaths: ['/vault/a.md'], statedChanges: [{ path, before: 'a', after: 'b' }] });
  expect(permissionShapeOf(edit('/vault/a.md'), '/vault').locality).toBe('inside-folder');
  expect(permissionShapeOf(edit('/etc/hosts'), '/vault').locality).toBe('elsewhere');
});

describe('what Running may answer in place', () => {
  it('a command whose arguments are the whole request, with the folder it runs in', () => {
    expect(runningAnswerOf(pendingOf(request()), '/vault', false)).toEqual({ kind: 'command', command: 'pnpm test', cwd: '/code/app' });
    expect(runningAnswerOf(pendingOf(request({ rawInput: { command: 'ls' } })), '/vault', false)).toEqual({ kind: 'command', command: 'ls', cwd: null });
  });

  it('a read of one judged path outside the folder, by that path', () => {
    expect(runningAnswerOf(pendingOf(read('/elsewhere/notes.md')), '/vault', false)).toEqual({ kind: 'outsideAccess', path: '/elsewhere/notes.md' });
    expect(runningAnswerOf(pendingOf(read('/repo/README.md')), '/repo/atlas', false)).toEqual({ kind: 'outsideAccess', path: '/repo/README.md' });
  });

  it.each<[string, PendingPermission]>([
    ['a write', pendingOf(request({ toolKind: 'edit', toolName: 'Edit', filePath: '/elsewhere/a.md', rawInput: { file_path: '/elsewhere/a.md' } }))],
    ['a delete', pendingOf(request({ toolKind: 'delete', filePath: '/elsewhere/a.md', rawInput: { file_path: '/elsewhere/a.md' } }))],
    ['an ontology change to review', pendingOf(request({ reviewKind: 'ontology-write', toolName: 'mcp__atlas-vault__add_concept', toolKind: 'edit', rawInput: { slug: 'x' } }))],
    ['a request without allow_once', pendingOf(request({ options: [ALL_OPTIONS[0]!, ALL_OPTIONS[1]!] }))],
    ['a request without an id', pendingOf(request({ requestId: null }))],
    ['a request whose id is absent', pendingOf(request({ requestId: undefined }))],
    ['a command run in the background', pendingOf(request({ rawInput: { command: 'pnpm dev', run_in_background: true } }))],
    ['a command with an argument the row cannot show', pendingOf(request({ rawInput: { command: 'ls', dangerouslyDisableSandbox: true } }))],
    ['a command naming files', pendingOf(request({ statedPaths: ['/elsewhere/a.md'] }))],
    ['a read inside the folder', pendingOf(read('/vault/notes.md'))],
    ['a read known only by the agent\'s own list', pendingOf(request({ toolKind: 'read', rawInput: {}, statedPaths: ['/elsewhere/a.md'] }))],
    ['a server asking for consent', pendingOf(read('/elsewhere/a.md', { toolCallId: 'elicitation-1', rawInput: { serverName: 'x', file_path: '/elsewhere/a.md' } }))],
    ['a request of an unknown kind', pendingOf(request({ toolKind: 'switch_mode', rawInput: {} }))],
  ])('opens %s in its conversation', (_name, pending) => {
    expect(runningAnswerOf(pending, '/vault', false)).toEqual({ kind: 'openThere' });
  });

  it('opens a command there while a review holds Allow back', () => {
    expect(runningAnswerOf(pendingOf(request()), '/vault', true)).toEqual({ kind: 'openThere' });
  });

  it('keeps a request id of zero', () => {
    expect(runningAnswerOf(pendingOf(request({ requestId: 0 })), '/vault', false).kind).toBe('command');
  });
});

describe('a press on Running', () => {
  afterEach(() => chatWaits.reset());

  /** A conversation publishing its open request as the panel does, answered through `send`. */
  function publish(pending: PendingPermission, open: { current: PendingPermission | null }) {
    const key = chatWaitKeyOf(pending.request, null);
    chatWaits.hold(key, { agent: 'Claude Code', folderName: 'vault', answer: runningAnswerOf(pending, '/vault', false) });
    chatWaits.answerBy(key, runningResponder(pending, {
      isOpen: (candidate) => open.current === candidate,
      send: (answered, optionId) => {
        open.current = null;
        answered.resolve(optionId);
      },
    }));
    return key;
  }

  it('sends that request\'s own allow_once id exactly once, to its own session', () => {
    const resolveOne = vi.fn();
    const resolveTwo = vi.fn();
    const one = pendingOf(request(), resolveOne);
    const two = pendingOf(request({ sessionId: 's-2', options: [{ kind: 'allow_once', name: 'Allow', optionId: 'allow-2' }] }), resolveTwo);
    const keyOne = publish(one, { current: one });
    publish(two, { current: two });

    expect(keyOne).toBe('s-1:7');
    expect(chatWaits.respond(keyOne, 'allow_once')).toBe('sent');
    expect(chatWaits.respond(keyOne, 'allow_once')).toBe('answeredThere');
    expect(resolveOne).toHaveBeenCalledTimes(1);
    expect(resolveOne).toHaveBeenCalledWith('allow-1');
    expect(resolveTwo).not.toHaveBeenCalled();
  });

  it('sends that request\'s own reject_once id for Deny', () => {
    const resolve = vi.fn();
    const pending = pendingOf(request(), resolve);
    const key = publish(pending, { current: pending });
    expect(chatWaits.respond(key, 'reject_once')).toBe('sent');
    expect(resolve).toHaveBeenCalledExactlyOnceWith('reject-1');
  });

  it('sends nothing after the card answered', () => {
    const resolve = vi.fn();
    const pending = pendingOf(request(), resolve);
    const open = { current: pending as PendingPermission | null };
    const key = publish(pending, open);
    // The card answers: the conversation no longer holds the request, and its wait closes after.
    pending.resolve('allow-1');
    open.current = null;
    expect(chatWaits.respond(key, 'allow_once')).toBe('answeredThere');
    chatWaits.close(key);
    expect(chatWaits.respond(key, 'allow_once')).toBe('answeredThere');
    expect(resolve).toHaveBeenCalledTimes(1);
  });

  it('never sends allow_always, whatever choice reaches it', () => {
    const resolve = vi.fn();
    const pending = pendingOf(request(), resolve);
    const respond = runningResponder(pending, { isOpen: () => true, send: (answered, optionId) => answered.resolve(optionId) });
    respond('allow_once');
    respond('reject_once');
    expect(
      () => respond('allow_always' as never),
      '[R-TURN-8] a lasting allow was chosen for the person: only the person chooses one',
    ).toThrow();
    expect(resolve.mock.calls.flat()).toEqual(['allow-1', 'reject-1']);
    expect(chatWaits.respond('s-1:7', 'allow_always' as never)).toBe('answeredThere');
  });
});
