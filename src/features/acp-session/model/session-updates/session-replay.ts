import { ownValue } from '@/shared/lib/own-value';

import { nextEventId, type AcpEvent } from '../conversation/acp-events';
import { readRequestLine } from '@/shared/lib/agent-request/request-line';
import { toolRowOf, withToolUpdate } from './tool-row';

/**
 * A loaded conversation as its agent tells it again. Claude's and Codex's adapters send the whole
 * history as ordinary `session/update`s before they answer `session/load`; others send it after. It
 * happened before this session, so it makes rows and nothing else: no undo, no receipt, no usage.
 */
export interface SessionReplay {
  readonly sessionId: string;
  /** Whether the agent has yet to answer `session/load`. */
  loading: boolean;
  /** The rows told before the answer, held back so that a long history reaches the screen once. */
  readonly rows: AcpEvent[];
  /** Adds an update to `rows`, the array it changes in place; false when it draws nothing. */
  tell: (rows: AcpEvent[], update: Record<string, unknown>) => boolean;
}

const TOLD_KINDS: Readonly<Record<string, 'user' | 'agent' | 'thought'>> = {
  user_message_chunk: 'user',
  agent_message_chunk: 'agent',
  agent_thought_chunk: 'thought',
};

/** What Claude keeps in its history where a turn was stopped, told as if the person had written it. */
const STOPPED_BY_PERSON = /^\[Request interrupted by user(?: for tool use)?\]$/u;

/** The updates that draw a row in a conversation told again. */
export const isToldUpdate = (kind: unknown): boolean =>
  typeof kind === 'string' && (ownValue(TOLD_KINDS, kind) !== undefined || kind === 'tool_call' || kind === 'tool_call_update');

/**
 * `alreadyShown`: the screen still holds this conversation, with lines only the app knows, after an
 * idle stop or a restart. Its history is then not told twice; what the agent says on its own still shows.
 */
export function createSessionReplay(sessionId: string, alreadyShown: boolean): SessionReplay {
  let lastMessageId: unknown;
  let toldAgain = false;
  let afterStop = false;
  const replay: SessionReplay = {
    sessionId,
    loading: true,
    rows: [],
    tell: (rows, update) => {
      toldAgain ||= replay.loading || update.sessionUpdate === 'user_message_chunk';
      if (alreadyShown && toldAgain) return false;
      const kind = ownValue(TOLD_KINDS, String(update.sessionUpdate));
      if (kind) {
        const text = (update.content as { text?: unknown } | undefined)?.text;
        if (typeof text !== 'string' || !text) return false;
        if (kind === 'user' && STOPPED_BY_PERSON.test(text.trim())) {
          afterStop = true;
          return false;
        }
        tellWords(rows, kind, text, afterStop || startsMessage(rows.at(-1), update.messageId, lastMessageId));
        afterStop = false;
        lastMessageId = update.messageId;
        return true;
      }
      const id = update.toolCallId;
      const at = typeof id === 'string' ? rows.findLastIndex((row) => row.kind === 'tool' && row.id === id) : -1;
      const row = rows[at];
      if (row?.kind === 'tool') rows[at] = withToolUpdate(row, update, false);
      else if (update.sessionUpdate === 'tool_call') rows.push({ ...toolRowOf(update, false), replayed: true });
      else return false;
      return true;
    },
  };
  return replay;
}

/** Told without ids, words after a request Atlas wrote are the person's next message: joined to it, they would hide behind its short line. */
const startsMessage = (last: AcpEvent | undefined, id: unknown, lastId: unknown): boolean =>
  id === undefined ? last?.kind === 'user' && last.shown !== undefined : id !== lastId;

/** A prompt's blocks and an answer's chunks join one row; a new message of the agent starts a new paragraph, the person's a new row. */
function tellWords(rows: AcpEvent[], kind: 'user' | 'agent' | 'thought', text: string, newMessage: boolean): void {
  const last = rows.at(-1);
  if (last?.kind !== kind || (kind === 'user' && newMessage)) {
    rows.push(kind === 'user' ? { kind, id: nextEventId(), ...readRequestLine(text) } : { kind, id: nextEventId(), text });
    return;
  }
  const between = kind === 'user' ? '\n' : newMessage ? '\n\n' : '';
  rows[rows.length - 1] = { ...last, text: last.text + between + text };
}
