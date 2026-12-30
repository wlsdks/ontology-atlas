import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';

import { call } from '@/shared/lib/atlas-client/call';
import { openStream } from '@/shared/lib/atlas-client/open-stream';

import { createPlaceChoice, hearingOf, talkOffer, type TalkOffer, type TalkPlace } from '../../../model/talk/talk-place';
import { rowStandingOf, type RowStanding } from '../../../model/talk/row-standing';
import type { FirstQuestion } from '@/shared/contract/task-asks';
import { createResumedTalk } from '@/shared/lib/agent-chat/talk/resumed-talk';
import { createTaskTalk, type TaskTalk } from '@/shared/lib/agent-chat/talk/task-talk';

/** Which agent's conversation: each of a task has one of its own. */
export interface TalkOf {
  task: string;
  terminal: string;
}

export const openTalk = (of: TalkOf): TaskTalk =>
  createTaskTalk({
    read: ({ onSnapshot, onChange, onFailed }) => openStream('task_talk', of, { onSnapshot: ({ talk }) => onSnapshot(talk), onItem: ({ change }) => onChange(change), onFailed }),
    before: async (line) => {
      const reply = await call('task_talk_before', { of, line });
      return reply.kind === 'ok' ? reply.value : 'lost';
    },
  });

const places = createPlaceChoice();
/** Another task opens on its terminal next. */
export const showTerminalOf = (terminal: string): void => places.choose(terminal, 'terminal');
const NOTHING_TO_HEAR = () => () => {};
const NEVER = () => false;

/** The conversation in the middle now, whoever draws it. */
let standing: { of: TalkOf; talk: TaskTalk } | null = null;
const lookers = new Set<() => void>();
const stands = (now: typeof standing) => {
  standing = now;
  lookers.forEach((look) => look());
};
export function standsInTheMiddle(one: { of: TalkOf; talk: TaskTalk }): () => void {
  stands(one);
  return () => {
    if (standing === one) stands(null);
  };
}
const lookAtTheMiddle = (look: () => void) => {
  lookers.add(look);
  return () => void lookers.delete(look);
};
/** The task whose conversation stands in the middle, also one that no agent runs. */
export const useTaskInTalk = (): string | null => useSyncExternalStore(lookAtTheMiddle, () => standing?.of.task ?? null);

/** What Continue opened goes on from the conversation that stood there as it was pressed. */
function goingOn(of: TalkOf) {
  const talk = openTalk(of);
  const before = standing?.of.task === of.task && standing.of.terminal !== of.terminal ? standing : null;
  const said = before?.talk.read().talk;
  if (!before || !said) return { talk, saidIn: null, standsIn: NEVER };
  const resumed = createResumedTalk(talk, said);
  return { talk: resumed, saidIn: before.of, standsIn: resumed.standsIn };
}

export interface AgentTalk {
  offer: TalkOffer;
  /** Where the middle stands now. */
  place: TalkPlace;
  choose: (place: TalkPlace) => void;
  /** `null` where there is no agent to hear. */
  of: TalkOf | null;
  talk: TaskTalk | null;
  /** While the agent opens this conversation again: what stands there was said in the terminal before. */
  resumes: { saidIn: TalkOf; asksFirst: FirstQuestion | null } | null;
}

/** What the open conversation says of its task's row. A word more in it draws nothing again. */
export function useRowStanding({ offer, talk, resumes }: AgentTalk): RowStanding | null {
  const subscribe = talk?.subscribe ?? NOTHING_TO_HEAR;
  const now = () => (offer === 'both' && resumes === null ? talk?.read().talk : null);
  const stands = useSyncExternalStore(subscribe, () => now()?.stands);
  const turns = useSyncExternalStore(subscribe, () => now()?.turns);
  const asks = useSyncExternalStore(subscribe, () => now()?.asks);
  return stands && turns && asks ? rowStandingOf({ stands, turns, asks }) : null;
}

/**
 * The conversation of the agent in the middle, and whether it or its terminal stands there. A task opens on its terminal,
 * and stays in its conversation where Continue was pressed in it. Only what decides that draws the screen again.
 */
export function useAgentTalk({ task, terminal, isRunning, isListed, isContinued }: { task: string | null; terminal: string | null; isRunning: boolean; isListed: boolean; isContinued: boolean }): AgentTalk {
  // A browser has no agents.
  const of = useMemo(() => (task !== null && terminal !== null && isTauri() ? { task, terminal } : null), [task, terminal]);
  const opened = useMemo(() => (of === null ? null : isContinued ? goingOn(of) : { talk: openTalk(of), saidIn: null, standsIn: NEVER }), [of, isContinued]);
  const talk = opened?.talk ?? null;
  const saidIn = opened?.saidIn ?? null;
  const subscribe = talk?.subscribe ?? NOTHING_TO_HEAR;
  const hears = useSyncExternalStore(subscribe, () => (talk ? hearingOf(talk.read()) : 'unread'));
  const isStandIn = useSyncExternalStore(subscribe, opened?.standsIn ?? NEVER);
  const asksFirst = useSyncExternalStore(subscribe, () => talk?.read().talk?.asksFirst ?? null);
  const chosen = useSyncExternalStore(places.subscribe, () => places.of(terminal));
  // It stays so also after a look at another task.
  useEffect(() => {
    if (terminal !== null && saidIn !== null && places.of(terminal) === null) places.choose(terminal, 'talk');
  }, [terminal, saidIn]);
  const offer = talkOffer(hears, { isRunning, isListed });
  const place = chosen ?? (saidIn === null ? 'terminal' : 'talk');
  return {
    offer,
    place: offer === 'both' || offer === 'waits' ? place : 'terminal',
    choose: (to) => terminal !== null && places.choose(terminal, to),
    of,
    talk,
    resumes: isStandIn && saidIn !== null ? { saidIn, asksFirst } : null,
  };
}
