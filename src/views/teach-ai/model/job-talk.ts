import { lastTurnEndedEarly } from '@/features/agent-talk';
import type { TalkSessionTold } from '@/widgets/agent-talk-panel';

/** The job's conversation, where a case would stand by its number. */
export const TALK = 'talk';

export type TalkState = 'unsent' | 'writing' | 'asks' | 'answered' | 'ended' | 'failed';

/** The conversation a job was handed over in, for as long as the app runs. */
export interface Talk {
  /** Names the prepared line: the box takes each once. */
  nonce: number;
  /** The program's own name for the conversation, to come back to it; `null` until something was sent. */
  sessionId: string | null;
  state: TalkState;
}

let lines = 0;

export function newTalk(): Talk {
  lines += 1;
  return { nonce: lines, sessionId: null, state: 'unsent' };
}

/** The prepared line names the job, so one that still waits is written again under the new name. */
export const underName = (talk: Talk | null): Talk | null => (talk?.state === 'unsent' ? newTalk() : talk);

/** Whether the agent is in the middle of a turn, also while it waits for a permission. */
export const isTalking = (talk: Talk | null) => talk?.state === 'writing' || talk?.state === 'asks';

/**
 * Told to the agent beside the app's own handoff. Without it a CSV cost the person one to five questions about a
 * shell command and a spreadsheet two to four; with it none and one (sixteen runs, 2026-12-25, Claude).
 */
export const jobTalkAppendix = (addRule: string, jobPath: string | null) => [
  'The person here is not an engineer and cannot judge a shell command.',
  ...(jobPath === null ? [] : [`The rules of the job on this page are in \`${jobPath}\`; read that file first.`]),
  'Find and read files with your file tools, never with a command.',
  'Only when a file cannot be read that way, as with a spreadsheet, first say in one plain sentence of their language what you are about to do and that it changes nothing, then read it with one command that needs nothing installed.',
  'Answer in the conversation, and write a file only when they ask for one.',
  `What they settle here is not kept for next time, and only they can keep it: when they settle something a later case would need too, do the work with it, then say in one short sentence that "${addRule}" beside the job\'s rules on this page keeps it.`,
].join(' ');

/** Its kept panel (`keptPanels`): each job has its own, so one customer's material does not meet another job unless a person opens it there. */
export const talkKey = (rootPath: string, workId: string, runtimeId: string) => `teach:${rootPath}:${workId}:${runtimeId}`;

function stateOf({ status, events, pending, sessionId }: TalkSessionTold): TalkState {
  if (pending) return 'asks';
  if (status === 'thinking') return 'writing';
  if (status === 'error' || status === 'exited') return 'failed';
  if (lastTurnEndedEarly(sessionId, events)) return 'ended';
  return events.findLast(({ kind }) => kind !== 'notice' && kind !== 'thought')?.kind === 'agent' ? 'answered' : 'ended';
}

/** One nobody hears of any more: a turn it was in has ended. */
export const settled = (talk: Talk): Talk => (isTalking(talk) ? { ...talk, state: 'ended' } : talk);

/** The conversation after what its panel told; `null` once that is gone. The same one when nothing moved. */
export function withTold(talk: Talk, told: TalkSessionTold | null): Talk {
  if (told === null) return settled(talk);
  if (!told.events.some(({ kind }) => kind === 'user')) {
    // A blank one in place of the one that was read: the person began anew. One that is still loading has no name yet.
    const isNew = talk.sessionId !== null && told.status === 'ready' && told.sessionId !== null && told.sessionId !== talk.sessionId;
    if (isNew) return newTalk();
    // Its lines went in the middle of a turn, as when a new one that was asked for did not start.
    return settled(talk);
  }
  // An agent that starts again under its lines has said nothing new.
  const state = told.status === 'starting' || told.status === 'idle' ? talk.state === 'unsent' ? 'ended' : talk.state : stateOf(told);
  const sessionId = told.sessionId ?? talk.sessionId;
  return state === talk.state && sessionId === talk.sessionId ? talk : { ...talk, state, sessionId };
}
