import type { TurnLimit } from '@/shared/contract/task-asks';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { holdWords } from '@/shared/lib/navigation/kept-words';

import { createTalkBoxes, type SendBecame, type StopBecame } from './talk-boxes';

async function send(message: { terminal: string; id: string; text: string; limit: TurnLimit }): Promise<SendBecame> {
  const pressed = await offerAndPress('talk_send', message);
  if (pressed.kind === 'unknown') return pressed;
  if (pressed.kind === 'failed') return { kind: 'refused', code: pressed.failure.code };
  const became = pressed.value[0]!;
  if (became.kind === 'done') return became.did;
  return became.kind === 'unknown' ? became : { kind: 'refused', code: became.failure.code };
}

async function stop(terminal: string): Promise<StopBecame> {
  const pressed = await offerAndPress('talk_stop', { terminal });
  if (pressed.kind === 'unknown') return pressed;
  const became = pressed.kind === 'ok' ? pressed.value[0]! : { kind: 'not-done' as const, failure: pressed.failure };
  return became.kind === 'not-done' ? { kind: 'refused', code: became.failure.code } : became;
}

/** This page's boxes: leaving a conversation, a task or the screen and coming back finds what was written. */
export const talkBoxes = createTalkBoxes({ send, stop, newId: () => crypto.randomUUID(), now: Date.now, hold: (key, holds) => holdWords(`talk-box:${key}`, holds) });
