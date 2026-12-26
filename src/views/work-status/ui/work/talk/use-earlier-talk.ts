import { useEffect, useState, useSyncExternalStore } from 'react';
import { isTauri } from '@tauri-apps/api/core';

import type { TaskTalk } from '@/shared/lib/agent-chat/talk/task-talk';
import { call } from '@/shared/lib/atlas-client/call';

import { hearingOf } from '../../../model/talk/talk-place';
import { openTalk, type TalkOf } from './use-agent-talk';

/** `wordless`: nothing of it is kept, or nobody said a word. `unknown`: it was not asked for, or could not be read. */
export type EarlierTalk = { is: 'reads' } | { is: 'wordless' } | { is: 'unknown' } | { is: 'here'; of: TalkOf; talk: TaskTalk };

/** What was read is let go of once many others were read; it is asked for again this often. */
const MOST_ASKS = 3;
const NOTHING_TO_HEAR = () => () => {};

/** What was said in a task that no agent runs, read once it stands on the stage. `null`: no such task, so nothing is read. */
export function useEarlierTalk(task: string | null): EarlierTalk {
  const [asks, setAsks] = useState(1);
  const [found, setFound] = useState<{ of: TalkOf; talk: TaskTalk } | 'wordless' | 'unknown' | null>(null);
  // A browser has no agents.
  const asked = task !== null && isTauri() ? task : null;
  useEffect(() => {
    if (asked === null) return;
    let isLeft = false;
    void call('task_earlier_talk', { task: asked }).then((reply) => {
      if (isLeft) return;
      if (reply.kind !== 'ok') return setFound('unknown');
      const { terminal } = reply.value;
      const of = terminal === null ? null : { task: asked, terminal };
      setFound(of === null ? 'wordless' : { of, talk: openTalk(of) });
    });
    return () => {
      isLeft = true;
    };
  }, [asked, asks]);
  const read = typeof found === 'object' ? found : null;
  const hears = useSyncExternalStore(read?.talk.subscribe ?? NOTHING_TO_HEAR, () => (read ? hearingOf(read.talk.read()) : null));
  if (hears === 'unread') {
    setFound(asks < MOST_ASKS ? null : 'unknown');
    if (asks < MOST_ASKS) setAsks(asks + 1);
  }
  if (asked === null) return { is: 'unknown' };
  if (read === null) return found === 'wordless' ? { is: 'wordless' } : found === 'unknown' ? { is: 'unknown' } : { is: 'reads' };
  return hears === null || hears === 'unread' ? { is: 'reads' } : hears === 'wordless' ? { is: 'wordless' } : { is: 'here', ...read };
}
