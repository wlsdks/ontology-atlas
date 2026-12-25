import { Channel } from '@tauri-apps/api/core';

import { ask, type Acts, type Failed, type Sent, type SharedCode } from './call';

type Codes<Name extends keyof Acts> = Acts[Name]['code'] | SharedCode;

/** What a press may be made of, and what to show before it. Only Rust makes one. */
export interface Offer<Name extends keyof Acts> {
  readonly act: Name;
  readonly id: string;
  readonly shown: Acts[Name]['shown'];
}

/**
 * How the change of one target ended. `unknown`: it was begun, and Atlas cannot tell. `isUnrecorded`: the
 * disk had no room for its line in the act log, which only clearing build output may go on without.
 */
export type Became<Name extends keyof Acts> = ({ kind: 'done'; did: Acts[Name]['did'] } | { kind: 'not-done'; failure: Failed<Codes<Name>> } | { kind: 'unknown' }) & { isUnrecorded?: true };

/** `n` counts the offer's targets from 0; `became` is `null` as Rust turns to it. */
export interface Step<Name extends keyof Acts> {
  n: number;
  became: Became<Name> | null;
}

/** What leaves open whether anything was changed: the press may have run, its answer was lost, or an earlier Atlas had it. */
const LEAVES_OPEN = ['bridge-broken', 'atlas-defect', 'act-on-record', 'act-cut-off'] as const;
type LeavesOpen = (typeof LEAVES_OPEN)[number];

/**
 * What became of a press. `failed`: it was refused, and changed nothing. `unknown`: it may have changed
 * some targets, all or none, so no screen may say that nothing was changed.
 */
export type Pressed<Name extends keyof Acts> =
  | { kind: 'ok'; value: Became<Name>[] }
  | { kind: 'failed'; failure: Failed<Exclude<Codes<Name>, LeavesOpen>> }
  | { kind: 'unknown' };

/** The presses under way, by their offer. */
const pressed = new Map<string, Promise<unknown>>();

/** Reads what the act would change, and changes nothing. */
export const offer = <Name extends keyof Acts>(name: Name, input: Sent<Acts[Name]['input']>) =>
  ask<Offer<Name>, Acts[Name]['code']>(name, { ask: 'offer', input });

/** Offers and presses at once, where the person's press already said it all and nothing is shown before. */
export async function offerAndPress<Name extends keyof Acts>(name: Name, input: Sent<Acts[Name]['input']>): Promise<Pressed<Name> | { kind: 'failed'; failure: Failed<Codes<Name>> }> {
  const offered = await offer(name, input);
  return offered.kind === 'ok' ? press(offered.value) : offered;
}

/**
 * Makes the changes offered. Pressed again, the same offer has the same answer and changes nothing;
 * while it runs, that is this very promise, and only the first press hears the steps. No step is
 * heard after the answer, which holds every ending.
 */
export function press<Name extends keyof Acts>(offered: Offer<Name>, onStep: (step: Step<Name>) => void = () => {}): Promise<Pressed<Name>> {
  const running = pressed.get(offered.id);
  if (running) return running as Promise<Pressed<Name>>;
  const answer = pressedOnce(offered, onStep).finally(() => pressed.delete(offered.id));
  pressed.set(offered.id, answer);
  return answer;
}

async function pressedOnce<Name extends keyof Acts>({ act: name, id }: Offer<Name>, onStep: (step: Step<Name>) => void): Promise<Pressed<Name>> {
  let isAnswered = false;
  const steps = new Channel<Step<Name>>((step) => {
    if (!isAnswered) onStep(step);
  });
  const reply = await ask<Became<Name>[], Acts[Name]['code']>(name, { ask: 'press', id, steps });
  isAnswered = true;
  if (reply.kind === 'ok') return reply;
  return isRefusal(reply.failure) ? { kind: 'failed', failure: reply.failure } : { kind: 'unknown' };
}

const isRefusal = <Code extends string>(failure: Failed<Code>): failure is Failed<Exclude<Code, LeavesOpen>> =>
  !(LEAVES_OPEN as readonly string[]).includes(failure.code);
