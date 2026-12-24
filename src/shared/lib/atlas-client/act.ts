import { Channel } from '@tauri-apps/api/core';

import { ask, type Acts, type Failed, type Reply, type Sent, type SharedCode } from './call';

type Codes<Name extends keyof Acts> = Acts[Name]['code'] | SharedCode;

/** What a press may be made of, and what to show before it. Only Rust makes one. */
export interface Offer<Name extends keyof Acts> {
  readonly act: Name;
  readonly id: string;
  readonly shown: Acts[Name]['shown'];
}

/** How the change of one target ended. `unknown`: it was begun, and Atlas cannot tell. */
export type Became<Name extends keyof Acts> = { kind: 'done'; did: Acts[Name]['did'] } | { kind: 'not-done'; failure: Failed<Codes<Name>> } | { kind: 'unknown' };

/** `n` counts the offer's targets from 0; `became` is `null` as Rust turns to it. */
export interface Step<Name extends keyof Acts> {
  n: number;
  became: Became<Name> | null;
}

type Pressed<Name extends keyof Acts> = Promise<Reply<Became<Name>[], Codes<Name>>>;

/** The presses under way, by their offer. */
const pressed = new Map<string, Promise<unknown>>();

/** The last call of each act, which the next one waits for. */
const turns = new Map<string, Promise<unknown>>();

/** Reads what the act would change, and changes nothing. */
export const offer = <Name extends keyof Acts>(name: Name, input: Sent<Acts[Name]['input']>) =>
  ask<Offer<Name>, Acts[Name]['code']>(name, { ask: 'offer', input });

/**
 * Makes the changes offered. Pressed again, the same offer has the same answer and changes nothing;
 * while it runs, that is this very promise, and only the first press hears the steps.
 */
export function press<Name extends keyof Acts>({ act: name, id }: Offer<Name>, onStep: (step: Step<Name>) => void = () => {}): Pressed<Name> {
  const running = pressed.get(id);
  if (running) return running as Pressed<Name>;
  const steps = new Channel<Step<Name>>(onStep);
  const answer = ask<Became<Name>[], Acts[Name]['code']>(name, { ask: 'press', id, steps }).finally(() => pressed.delete(id));
  pressed.set(id, answer);
  return answer;
}

/**
 * An act of one target whose button already says all there is to say: offered and pressed at once.
 * Calls of one act run one after another, each offered when its turn comes, so a second save is
 * neither refused for the first nor made from what the first has changed.
 */
export function act<Name extends keyof Acts>(name: Name, input: Sent<Acts[Name]['input']>): Promise<Became<Name>> {
  const before = turns.get(name) ?? Promise.resolve();
  const mine = before.then(() => offeredAndPressed(name, input));
  turns.set(name, mine);
  return mine.finally(() => {
    if (turns.get(name) === mine) turns.delete(name);
  });
}

/** Never rejects, so no turn after it is lost. */
async function offeredAndPressed<Name extends keyof Acts>(name: Name, input: Sent<Acts[Name]['input']>): Promise<Became<Name>> {
  const offered = await offer(name, input);
  const answer = offered.kind === 'ok' ? await press(offered.value) : offered;
  if (answer.kind === 'failed') return { kind: 'not-done', failure: answer.failure };
  return answer.value[0] ?? { kind: 'unknown' };
}
