import { describe, expect, it } from 'vitest';

import type { TalkPermissionRequest } from './permission-request';
import { shellCommandOf } from './shell-command';

function shell(rawInput: Record<string, unknown>, toolKind: TalkPermissionRequest['toolKind'] = 'execute'): TalkPermissionRequest {
  return { title: null, toolCallId: 'c1', toolName: 'Bash', toolKind, filePath: null, rawInput, reviewKind: 'permission', options: [] };
}

describe('the shell command a request runs', () => {
  it('reads the command and the folder it runs in', () => {
    expect(shellCommandOf(shell({ command: 'ls', description: 'List', timeout: 1000, cwd: '/code' }))).toEqual({ command: 'ls', cwd: '/code' });
    expect(shellCommandOf(shell({ command: 'ls', run_in_background: false }))).toEqual({ command: 'ls', cwd: null });
  });

  it.each<[string, TalkPermissionRequest]>([
    ['a request of another kind', shell({ command: 'ls' }, 'read')],
    ['no command', shell({ description: 'List' })],
    ['an empty command', shell({ command: '' })],
    ['a command given as a list', shell({ command: ['ls'] })],
    ['a background run', shell({ command: 'ls', run_in_background: true })],
    ['an unknown argument', shell({ command: 'ls', dangerouslyDisableSandbox: true })],
    ['a folder that is not text', shell({ command: 'ls', cwd: 7 })],
  ])('reads nothing from %s', (_name, request) => {
    expect(shellCommandOf(request)).toBeNull();
  });
});
