import type { TalkSendInput } from '@/shared/contract/task-asks';
import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { holdWords } from '@/shared/lib/navigation/kept-words';
import { keepUnsentWords, unsentPlaces, unsentWords } from '@/shared/lib/agent-chat/unsent-words';

import { createTalkBoxes, type SendBecame, type StopBecame } from './talk-boxes';

async function send(message: TalkSendInput): Promise<SendBecame> {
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

/** Enters a command of the program at its input line, past the box and what is written there. `unsure`: it may stand there without its Enter; `refused`: nothing was typed. */
export async function enterCommand(terminal: string, command: string): Promise<'entered' | 'unsure' | 'refused'> {
  const became = await send({ terminal, id: crypto.randomUUID(), text: command, limit: 'follows' });
  if (became.kind === 'command-entered') return 'entered';
  return became.kind === 'refused' || became.kind === 'needs-new-start' ? 'refused' : 'unsure';
}

/** How the name of a panel's box begins. */
export const PANEL_BOX = 'panel:';

const placeOf = (key: string) => `talk-box:${key}`;

/** The box of a panel is named by its terminal, which the next run does not have. */
const standsAgain = (key: string) => !key.startsWith(PANEL_BOX);
const unsent = {
  read: (key: string) => (standsAgain(key) ? unsentWords(placeOf(key)) : ''),
  keep: (key: string, words: string) => (standsAgain(key) ? keepUnsentWords(placeOf(key), words) : holdWords(placeOf(key), words.trim() !== '')),
};

/** This page's boxes: leaving a conversation, a task or the screen and coming back finds what was written, and so does opening Atlas again. */
export const talkBoxes = createTalkBoxes({ send, stop, newId: () => crypto.randomUUID(), now: Date.now, hold: (key, holds) => holdWords(`${placeOf(key)}:left`, holds), unsent });

/** Lets go of what was written to tasks that are not `listed` any more. */
export function forgetBoxesBut(listed: ReadonlySet<string>): void {
  const start = placeOf('');
  for (const place of unsentPlaces(start)) if (!listed.has(place.slice(start.length))) talkBoxes.forget(place.slice(start.length));
}
