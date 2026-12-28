import { useEffect, useState } from 'react';
import { isTauri } from '@tauri-apps/api/core';

import type { TaskAsk } from '@/shared/contract/task-asks';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { openStream } from '@/shared/lib/atlas-client/open-stream';

import { asksAfter } from './task-asks';

/** What the agents of started tasks ask now, while `isAsked`: a page without a waiting ticket reads nothing. */
export function useTaskAsks(isAsked: boolean): readonly TaskAsk[] {
  const [asks, setAsks] = useState<readonly TaskAsk[]>([]);
  useEffect(() => {
    if (!isAsked || !isTauri()) return undefined;
    const close = openStream('task_asks', {}, {
      onSnapshot: (snapshot) => setAsks((before) => asksAfter(before, snapshot)),
      onItem: (item) => setAsks((before) => asksAfter(before, item)),
      onFailed: () => setAsks([]),
    });
    return () => {
      close();
      setAsks([]);
    };
  }, [isAsked]);
  return asks;
}

/** Gives one question its one answer. `gone`: it no longer waited, and nothing was sent. */
export async function answerQuestion(ask: string, answer: string): Promise<'sent' | 'gone' | 'failed'> {
  const pressed = await offerAndPress('task_ask_answer', { ask, answer: { kind: 'choose', picked: [[answer]] } });
  if (pressed.kind !== 'ok') return 'failed';
  const [became] = pressed.value;
  if (became?.kind === 'done') return 'sent';
  return became?.kind === 'not-done' && became.failure.code === 'task-ask-not-waiting' ? 'gone' : 'failed';
}
