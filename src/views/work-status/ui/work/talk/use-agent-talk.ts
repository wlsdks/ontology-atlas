import { useMemo, useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';

import { call } from '@/shared/lib/atlas-client/call';
import { openStream } from '@/shared/lib/atlas-client/open-stream';

import { createPlaceChoice, talkOffer, type TalkOffer, type TalkPlace } from '../../../model/talk/talk-place';
import { createTaskTalk, type TaskTalk } from '../../../model/talk/task-talk';

/** Which agent's conversation: each of a task has one of its own. */
export interface TalkOf {
  task: string;
  terminal: string;
}

const openTalk = (of: TalkOf): TaskTalk =>
  createTaskTalk({
    read: ({ onSnapshot, onChange, onFailed }) => openStream('task_talk', of, { onSnapshot: ({ talk }) => onSnapshot(talk), onItem: ({ change }) => onChange(change), onFailed }),
    before: async (line) => {
      const reply = await call('task_talk_before', { of, line });
      return reply.kind === 'ok' ? reply.value : 'lost';
    },
  });

const places = createPlaceChoice();
const NOTHING_TO_HEAR = () => () => {};

export interface AgentTalk {
  offer: TalkOffer;
  /** Where the middle stands now. */
  place: TalkPlace;
  choose: (place: TalkPlace) => void;
  /** `null` where there is no agent to hear. */
  of: TalkOf | null;
  talk: TaskTalk | null;
}

/** The conversation of the agent in the middle, and whether it or its terminal stands there. Only what decides that draws the screen again. */
export function useAgentTalk({ task, terminal, isRunning, isListed }: { task: string | null; terminal: string | null; isRunning: boolean; isListed: boolean }): AgentTalk {
  // A browser has no agents.
  const of = useMemo(() => (task !== null && terminal !== null && isTauri() ? { task, terminal } : null), [task, terminal]);
  const talk = useMemo(() => of && openTalk(of), [of]);
  const hears = useSyncExternalStore(talk?.subscribe ?? NOTHING_TO_HEAR, () => {
    const now = talk?.read();
    return !now ? 'unread' : now.isUnread ? 'unread' : (now.talk?.hears ?? null);
  });
  const chosen = useSyncExternalStore(places.subscribe, () => places.of(terminal));
  const offer = talkOffer(hears, { isRunning, isListed });
  return { offer, place: offer === 'both' || offer === 'waits' ? chosen : 'terminal', choose: (place) => terminal !== null && places.choose(terminal, place), of, talk };
}
