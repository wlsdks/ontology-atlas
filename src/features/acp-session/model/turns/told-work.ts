import { asRecord, textValue } from '../adapter-json';
import type { AcpEvent } from '../conversation/acp-events';
import { readToolCommandArgument } from '../tool-calls/tool-targets';

/**
 * What an agent says of its own work beside its answers: whether it works, and the commands it left
 * in the background and still waits for, each as its call described it. Claude Code goes on by itself
 * when such a command ends, and the protocol has no word for a turn that no prompt opened.
 */
export type ToldWork = { atWork: boolean } | { background: readonly string[] };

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
  return message.subtype === BACKGROUND && Array.isArray(message.tasks)
    ? { background: message.tasks.map((task) => textValue(asRecord(task).description) ?? '') }
    : null;
}

/** The commands behind those descriptions, as the conversation's own calls wrote them; one no call matches is left out. */
export function commandsLeft(background: readonly string[], events: readonly AcpEvent[]): readonly string[] {
  const calls = events.flatMap((event) => {
    const command = event.kind === 'tool' ? readToolCommandArgument(event.rawInput) : null;
    return event.kind === 'tool' && command ? [{ command, described: textValue(asRecord(event.rawInput).description) ?? command }] : [];
  });
  return background.flatMap((described) => {
    const at = calls.findLastIndex((call) => call.described === described);
    return at < 0 ? [] : calls.splice(at, 1).map(({ command }) => command.replace(/\s+/g, ' ').trim());
  });
}
