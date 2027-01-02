import type { OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';

import type { LineCount } from '@/shared/contract/task-asks';

import type { ToolLocation } from '../tool-calls/tool-locations';
import type { ToolOutputEvidence } from '../tool-calls/tool-output';

/** The rule that refused a write: the problems Atlas found, or what Atlas holds a conversation in a terminal to. */
export type TalkRefusalReason =
  | { problems: readonly Pick<OrganizationProblem, 'code'>[] }
  | { heldBack: 'reads-only' | 'not-of-atlas' | 'not-for-a-helper' | 'not-of-the-round' | 'not-a-read' | 'folder-left-the-list' | 'not-judged' };

/** One row of the conversation, recorded only after it actually happened. */
export type TalkEvent =
  /**
   * `shown` is the one line the transcript shows for a request the app wrote; the agent receives `text`.
   * `fromPerson` marks one sent in the person's name; a conversation told again marks none.
   */
  | { kind: 'user'; id: string; text: string; shown?: string; fromPerson?: true }
  /** `shown` is the answer with what may be a secret masked, where it has one: a screen draws it, and `text` is read as data. */
  | { kind: 'agent'; id: string; text: string; shown?: string }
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
      /** How long a command ran, once it is over. */
      tookMs?: number;
      /** The lines a change of a file added and removed, where the program tells them. */
      changed?: LineCount;
      /** Told again by a loaded conversation: a line of its history, never something to act on. */
      replayed?: true;
    }
  | {
      kind: 'notice';
      id: string;
      text: string;
      /**
       * What `auto-refused` refused, or what `stopped-after-allow` was allowed to do, or the file that
       * `written-not-fitting` wrote, or what a failed step said of its failure.
       */
      detail?: string;
      /** Why `auto-refused` refused, when a rule of its own did, or what does not fit in a file that was written; the screen puts it in words. */
      because?: TalkRefusalReason;
      /** The concept an Atlas write named by `detail` is about, when it names one. */
      concept?: string;
      /** The model that `model-stands-in` has in the place of the one `detail` names. */
      model?: string;
      /** What a call allowed just before a stop may have done all the same. */
      may?: 'written' | 'run';
      /** The mode the adapter moved this session into, verbatim: it is the id the tool itself shows, and a friendly name for a mode this app refuses to offer would name something nobody can pick. */
      mode?: string;
      /** The mode it left, verbatim too. */
      from?: string;
      serverGate?: boolean;
    };

export type TalkSessionStatus =
  | 'idle'
  | 'starting'
  | 'ready'
  | 'thinking'
  | 'error'
  | 'exited';

/** An answer as a screen draws it. */
export const wordsShownOf = ({ text, shown }: Pick<Extract<TalkEvent, { kind: 'agent' }>, 'text' | 'shown'>): string => shown ?? text;

let eventSeq = 0;
export const nextEventId = () => `acp-evt-${(eventSeq += 1)}`;

const WORK_NOTICES: ReadonlySet<string> = new Set(['stopped-after-allow']);

/** Whether a row shows that the agent answered or was let do something: a turn with one is not "stopped before the answer". */
export function isWorkRow(event: { kind: TalkEvent['kind']; text?: string }): boolean {
  if (event.kind === 'notice') return WORK_NOTICES.has(event.text ?? '');
  return event.kind === 'agent' || event.kind === 'tool';
}
