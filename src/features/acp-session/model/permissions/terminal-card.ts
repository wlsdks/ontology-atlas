import type { AcpTerminalRequest } from '@/shared/lib/agent-chat/tauri-acp';

import { asRecord } from '../adapter-json';
import type { AcpPermissionRequest } from './permission-request';

/** `terminal/create` params as Rust takes them; null when the agent sent no command to run. */
export function readTerminalRequest(params: Record<string, unknown>): AcpTerminalRequest | null {
  const { command, args, env, cwd, outputByteLimit } = params;
  if (typeof command !== 'string' || command.length === 0) return null;
  const words = Array.isArray(args) ? args : [];
  if (!words.every((word) => typeof word === 'string')) return null;
  const variables = (Array.isArray(env) ? env : []).map(asRecord);
  if (!variables.every((entry) => typeof entry.name === 'string' && typeof entry.value === 'string')) return null;
  return {
    command,
    args: words as string[],
    env: variables.map((entry) => ({ name: entry.name as string, value: entry.value as string })),
    cwd: typeof cwd === 'string' ? cwd : null,
    outputByteLimit: typeof outputByteLimit === 'number' && outputByteLimit >= 0 ? outputByteLimit : null,
  };
}

function shellWord(word: string): string {
  return /^[\w@%+=:,./-]+$/.test(word) ? word : `'${word.replaceAll("'", `'\\''`)}'`;
}

/**
 * The card for a command Rust would not run unasked: shaped as an agent's own shell request, so it
 * reads like every other command card. `cardRequired` keeps every standing rule off it; only the
 * person answers.
 */
export function terminalCard(
  requestId: string | number | null,
  sessionId: string | null,
  request: AcpTerminalRequest,
): AcpPermissionRequest {
  const command = [request.command, ...(request.args ?? [])].map(shellWord).join(' ');
  return {
    requestId,
    sessionId,
    title: command,
    toolCallId: null,
    toolName: null,
    toolKind: 'execute',
    filePath: null,
    rawInput: request.cwd ? { command, cwd: request.cwd } : { command },
    reviewKind: 'permission',
    pathVerdict: 'ask',
    cardRequired: true,
    options: [
      { optionId: 'allow', kind: 'allow_once', name: null },
      { optionId: 'reject', kind: 'reject_once', name: null },
    ],
  };
}
