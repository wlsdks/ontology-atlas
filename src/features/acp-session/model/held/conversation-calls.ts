import type { AgentStartInput, ConversationsActs, ConversationsStreams } from '@/shared/contract/conversations';
import { offer, press, type Offer, type Pressed } from '@/shared/lib/atlas-client/act';
import { call, type Acts, type Sent } from '@/shared/lib/atlas-client/call';

declare module '@/shared/lib/atlas-client/call' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- adds the acts of this domain
  interface Acts extends ConversationsActs {}
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- adds the streams of this domain
  interface Streams extends ConversationsStreams {}
}

/** What became of a press of one target. `code` is `null` where nobody can tell whether it was carried out. */
export type Ended<Did> = { kind: 'done'; did: Did } | { kind: 'refused'; code: string | null };

function endedOf<Name extends keyof Acts>(pressed: Pressed<Name>): Ended<Acts[Name]['did']> {
  if (pressed.kind === 'failed') return { kind: 'refused', code: pressed.failure.code };
  const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
  if (became?.kind === 'done') return { kind: 'done', did: became.did };
  return { kind: 'refused', code: became?.kind === 'not-done' ? became.failure.code : null };
}

/** Offers an act and presses it at once: the person's press is what called it. */
export async function act<Name extends keyof ConversationsActs>(name: Name, input: Sent<Acts[Name]['input']>): Promise<Ended<Acts[Name]['did']>> {
  const offered = await offer(name, input);
  return offered.kind === 'ok' ? endedOf(await press(offered.value)) : { kind: 'refused', code: offered.failure.code };
}

export type StartOffered = { kind: 'offered'; conversation: string; begin: () => Promise<Ended<null>> } | { kind: 'refused'; code: string };

/** The conversation has its name before its program starts, so whoever lets go meanwhile can end it. */
export async function offerStart(input: Sent<AgentStartInput>): Promise<StartOffered> {
  const offered = await offer('agent_start', input);
  if (offered.kind === 'failed') return { kind: 'refused', code: offered.failure.code };
  const start: Offer<'agent_start'> = offered.value;
  return { kind: 'offered', conversation: start.shown.conversation, begin: async () => endedOf(await press(start)) };
}

/** The conversations this page holds or held since it was loaded. */
const heldHere = new Set<string>();
export const noteHeldHere = (conversation: string) => void heldHere.add(conversation);

/** What a screen wants to hold; `session` names the agent's own conversation where the person picked one. */
interface Wanted {
  runtimeId: string;
  vaultRoot: string;
  session: string | null;
}

let leftBehind: Promise<void> | null = null;

/**
 * The conversation that this window held before its page was loaded again, where it is the one the
 * screen wants and its program still runs. The others are ended, once: no screen would show them.
 */
export async function takeLeftBehind(window: string, wanted: Wanted | null): Promise<string | null> {
  if (leftBehind !== null) return leftBehind.then(() => null);
  let taken: string | null = null;
  leftBehind = (async () => {
    const held = await call('agent_conversations', {});
    if (held.kind === 'failed') return;
    const left = held.value.filter((one) => one.window === window && !heldHere.has(one.conversation));
    taken = left.find((one) => wanted !== null && one.stands !== 'no-program' && one.fix === null
      && one.runtime === wanted.runtimeId && one.vaultPath === wanted.vaultRoot
      && (wanted.session === null || one.session === wanted.session))?.conversation ?? null;
    if (taken !== null) heldHere.add(taken);
    await Promise.all(left.filter(({ conversation }) => conversation !== taken).map(({ conversation }) => act('agent_end', { conversation, keeps: 'nothing' })));
  })();
  await leftBehind;
  return taken;
}
