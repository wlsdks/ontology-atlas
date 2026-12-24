import { asRecord, textValue } from '../adapter-json';

/**
 * What an agent says of its own work beside its answers: whether it works, and how many commands it
 * left in the background and still waits for. Claude Code goes on by itself when such a command
 * ends, and the protocol has no word for a turn that no prompt opened.
 */
export type ToldWork = { atWork: boolean } | { background: number };

const STATE = 'session_state_changed';
const BACKGROUND = 'background_tasks_changed';

/** The extension notification Claude's adapter sends what `withToldWork` asked for in. */
export const TOLD_WORK_METHOD = '_claude/sdkMessage';

/** `session/new` and `session/load` ask for it per session; other agents have no such words. */
export function withToldWork(runtimeId: string, meta: Record<string, unknown> | null): Record<string, unknown> | null {
  if (runtimeId !== 'claude-acp') return meta;
  const emitRawSDKMessages = [STATE, BACKGROUND].map((subtype) => ({ type: 'system', subtype }));
  return { ...meta, claudeCode: { ...asRecord(meta?.claudeCode), emitRawSDKMessages } };
}

export function readToldWork(message: Record<string, unknown>): ToldWork | null {
  if (message.type !== 'system') return null;
  if (message.subtype === STATE) {
    const state = textValue(message.state);
    return state === null ? null : { atWork: state !== 'idle' };
  }
  return message.subtype === BACKGROUND && Array.isArray(message.tasks) ? { background: message.tasks.length } : null;
}
