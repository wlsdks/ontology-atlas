import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { call } from '@/shared/lib/atlas-client/call';
import { openStream } from '@/shared/lib/atlas-client/open-stream';
import { endTerminal } from '@/shared/lib/terminal-host/tauri-terminal-link';

import type { AnswerBecame, SendBecame, StopBecame, TalkWire } from './talk-contract';
import { openTalk } from './talk-open';

/** The conversation of a panel belongs to no task. */
const talkOf = (terminal: string) => ({ task: null, terminal });

async function answer(...[ask, given]: Parameters<TalkWire['answer']>): Promise<AnswerBecame> {
  const pressed = await offerAndPress('task_ask_answer', { ask, answer: given });
  if (pressed.kind === 'unknown') return 'unknown';
  const became = pressed.kind === 'ok' ? pressed.value[0]! : { kind: 'not-done' as const, failure: pressed.failure };
  if (became.kind !== 'not-done') return became.kind;
  return became.failure.code === 'task-ask-not-waiting' ? 'gone' : 'failed';
}

async function send({ terminal, id, text, limit, handFor }: Parameters<TalkWire['send']>[0]): Promise<SendBecame> {
  const pressed = await offerAndPress('talk_send', { terminal, id, text, limit, handFor });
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

/** The talk as Atlas carries it; `send` may be another's, whose box follows what it sends. */
export const pageTalkWire: TalkWire = {
  open: openTalk,
  read: (terminal, { onSnapshot, onChange, onFailed }) =>
    openStream('task_talk', talkOf(terminal), { onSnapshot: ({ talk }) => onSnapshot(talk), onItem: ({ change }) => onChange(change), onFailed }),
  send,
  stop,
  answer,
  hold: async (terminal, limitOfTalk, keepsAsking) => {
    const pressed = await offerAndPress('talk_hold', { terminal, limitOfTalk, keepsAsking });
    const became = pressed.kind === 'ok' ? pressed.value[0]! : null;
    return became?.kind === 'done' ? became.did : 'not-held';
  },
  step: async (terminal, step) => {
    const reply = await call('task_talk_step', { of: talkOf(terminal), step });
    return reply.kind === 'ok' ? reply.value : 'unread';
  },
  leftRunning: async (terminal) => {
    const reply = await call('talk_left_running', { terminal });
    return reply.kind === 'ok' ? reply.value : { kind: 'not-known' };
  },
  end: endTerminal,
  models: async (program, folder) => {
    const reply = await call('talk_models', { program, folder });
    return reply.kind === 'ok' ? reply.value : 'not-told';
  },
  commands: async (of) => {
    const reply = await call('talk_commands', of);
    return reply.kind === 'ok' ? reply.value.commands : [];
  },
  files: async (of, typed) => {
    const reply = await call('talk_files', { of, typed });
    return reply.kind === 'ok' ? reply.value.names : [];
  },
  account: async (of, opened) => {
    const reply = await call('talk_account', { of, opened });
    return reply.kind === 'ok' ? reply.value.account : null;
  },
  list: async (of) => {
    const reply = await call('panel_talks', of);
    return reply.kind === 'ok' ? { talks: reply.value.talks, isWhole: reply.value.unreadable === 0 } : { talks: [], isWhole: false };
  },
  show: async (of, panel, id) => {
    const reply = await call('panel_talk', { of, panel, id });
    return reply.kind === 'ok' ? reply.value : 'lost';
  },
  before: async (terminal, line) => {
    const reply = await call('task_talk_before', { of: talkOf(terminal), line });
    return reply.kind === 'ok' ? reply.value : 'lost';
  },
};
