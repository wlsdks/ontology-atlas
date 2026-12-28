import type { TalkWire } from '@/features/agent-talk/model/talk/talk-contract';
import type { Became } from '@/shared/lib/atlas-client/act';
import type { Acts } from '@/shared/lib/atlas-client/call';

import type { ActFakes } from './fake-operations';

/** Every one of them: a call the stand-in lacks fails only where nobody waits for it. */
const ACTS: Readonly<Record<keyof TalkWire, true>> = { open: true, read: true, send: true, stop: true, answer: true, step: true, hold: true, leftRunning: true, end: true, models: true, commands: true, files: true, account: true, list: true, show: true, before: true };

/** The page's way to a conversation, which reaches the stand-in of the test that runs at that moment. */
export const wireTo = (now: () => TalkWire): TalkWire =>
  Object.fromEntries((Object.keys(ACTS) as (keyof TalkWire)[]).map((act) => [act, (...given: never[]) => (now()[act] as (...all: never[]) => unknown)(...given)])) as unknown as TalkWire;

const refusal = <Code extends string>(code: Code) => ({ code, class: 'changed', retry: { kind: 'never' } }) as const;

/** What the message box writes and stops reaches the stand-in as Rust would take it. */
export function talkActs(now: () => TalkWire): ActFakes {
  let asked: Acts['talk_send']['input'] | null = null;
  let stopped = '';
  return {
    talk_send: {
      offer: (input) => { asked = input; return { shown: null }; },
      press: async (): Promise<Became<'talk_send'>[]> => {
        const became = await now().send({ ...asked!, handFor: asked!.handFor ?? null, says: null });
        if (became.kind === 'refused') return [{ kind: 'not-done', failure: refusal(became.code as Acts['talk_send']['code']) }];
        return [became.kind === 'unknown' ? became : { kind: 'done', did: became }];
      },
    },
    talk_stop: {
      offer: ({ terminal }) => { stopped = terminal; return { shown: null }; },
      press: async (): Promise<Became<'talk_stop'>[]> => {
        const became = await now().stop(stopped);
        if (became.kind === 'refused') return [{ kind: 'not-done', failure: refusal(became.code as Acts['talk_stop']['code']) }];
        return [became.kind === 'unknown' ? became : { kind: 'done', did: null }];
      },
    },
  };
}
