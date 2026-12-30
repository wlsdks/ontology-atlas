import { offerAndPress } from '@/shared/lib/atlas-client/act';

/** Gives one question its one answer. `gone`: it no longer waited, and nothing was sent. */
export async function answerQuestion(ask: string, answer: string): Promise<'sent' | 'gone' | 'failed'> {
  const pressed = await offerAndPress('task_ask_answer', { ask, answer: { kind: 'choose', picked: [[answer]] } });
  if (pressed.kind !== 'ok') return 'failed';
  const [became] = pressed.value;
  if (became?.kind === 'done') return 'sent';
  return became?.kind === 'not-done' && became.failure.code === 'task-ask-not-waiting' ? 'gone' : 'failed';
}
