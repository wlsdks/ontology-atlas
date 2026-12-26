import type { OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import type { ToolLocation } from '../tool-calls/tool-locations';
import type { ToolOutputEvidence } from '../tool-calls/tool-output';

/** The rule that refused a write: the only folder the turn may write in, the problems Atlas found, or what Atlas holds a conversation in a terminal to. */
export type AcpRefusalReason =
  | { only: 'organization' | 'deliverables' }
  | { problems: readonly Pick<OrganizationProblem, 'code'>[] }
  | { heldBack: 'reads-only' | 'not-of-atlas' | 'not-of-the-round' | 'not-a-read' | 'not-judged' };

/** A write refused without a card: the path or tool it named, and the rule when one of its own refused it. */
export interface AcpRefusal {
  reject: string;
  because?: AcpRefusalReason;
}

/** One row of the conversation, recorded only after it actually happened. */
export type AcpEvent =
  /**
   * `shown` is the one line the transcript shows for a request the app wrote; the agent receives `text`.
   * `fromPerson` marks one sent in the person's name; a conversation told again marks none.
   */
  | { kind: 'user'; id: string; text: string; shown?: string; fromPerson?: true }
  | { kind: 'agent'; id: string; text: string }
  | { kind: 'thought'; id: string; text: string }
  | {
      kind: 'tool';
      id: string;
      title: string;
      toolKind: string;
      status: string;
      /** The program says of this failed call that it was refused and never ran. Its history says so too. */
      refused?: true;
      rawInput?: unknown;
      /** The files the call says it touches; absent when it names none. */
      locations?: readonly ToolLocation[];
      /** The only record of how much came back (`tool-outcome.ts`); large ones are previews. */
      rawOutput?: unknown;
      /** A trimmed answer's analysis rows, held only until its turn is captured. */
      outputEvidence?: ToolOutputEvidence;
      /** Told again by a loaded conversation: a line of its history, never something to act on. */
      replayed?: true;
    }
  | {
      kind: 'notice';
      id: string;
      text: string;
      /**
       * What `auto-allowed` allowed (the vault-relative path the screen judged), or what
       * `applied-without-review` let through under the write rules (a file or tool name), or what
       * `auto-refused` refused, or what `question-withdrawn` had asked to do, or what
       * `stopped-after-allow` was allowed to do, or the file that `written-not-fitting` wrote,
       * or what a failed step said of its failure.
       */
      detail?: string;
      /** Why `auto-refused` refused, when a rule of its own did, or what does not fit in a file that was written; the screen puts it in words. */
      because?: AcpRefusalReason;
      /** The concept an Atlas write named by `detail` is about, when it names one. */
      concept?: string;
      /** What a call allowed just before a stop may have done all the same. */
      may?: 'written' | 'run';
      /** The mode the adapter moved this session into, verbatim: it is the id the tool itself shows, and a friendly name for a mode this app refuses to offer would name something nobody can pick. */
      mode?: string;
      /** The mode it left, verbatim too. */
      from?: string;
      serverGate?: boolean;
    };

export type AcpSessionStatus =
  | 'idle'
  | 'starting'
  | 'ready'
  | 'thinking'
  | 'error'
  | 'exited';

let eventSeq = 0;
export const nextEventId = () => `acp-evt-${(eventSeq += 1)}`;

const WORK_NOTICES: ReadonlySet<string> = new Set(['applied-without-review', 'auto-allowed', 'stopped-after-allow']);

/** Whether a row shows that the agent answered or was let do something: a turn with one is not "stopped before the answer". */
export function isWorkRow(event: { kind: AcpEvent['kind']; text?: string }): boolean {
  if (event.kind === 'notice') return WORK_NOTICES.has(event.text ?? '');
  return event.kind === 'agent' || event.kind === 'tool';
}

/** Streamed agent and thought chunks join the row they continue; every other event is a new row. */
export function appendEvent(previous: AcpEvent[], event: AcpEvent): AcpEvent[] {
  const last = previous.at(-1);
  if (last && (event.kind === 'agent' || event.kind === 'thought') && last.kind === event.kind) {
    const next = previous.slice();
    next[next.length - 1] = { ...last, text: last.text + event.text };
    return next;
  }
  return [...previous, event];
}
