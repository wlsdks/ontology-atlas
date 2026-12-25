import type { AgentChoiceInput, AgentEndInput, AgentPromptInput, AgentStartInput, ConversationsActs, ConversationsStreams, RequestAnswerInput } from '@/shared/contract/conversations';
import { offer, offerAndPress, press } from '@/shared/lib/atlas-client/act';
import { call, type Acts, type Sent } from '@/shared/lib/atlas-client/call';

declare module '@/shared/lib/atlas-client/call' {
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- adds the acts of this domain
  interface Acts extends ConversationsActs {}
  // eslint-disable-next-line @typescript-eslint/no-empty-object-type -- adds the streams of this domain
  interface Streams extends ConversationsStreams {}
}

/** What became of a press of one target. `code` is `null` where nobody can tell whether it was carried out. */
export type Ended<Did> = { kind: 'done'; did: Did } | { kind: 'refused'; code: string | null };

function endedOf<Name extends keyof Acts>(pressed: Awaited<ReturnType<typeof offerAndPress<Name>>>): Ended<Acts[Name]['did']> {
  if (pressed.kind === 'failed') return { kind: 'refused', code: pressed.failure.code };
  const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
  if (became?.kind === 'done') return { kind: 'done', did: became.did };
  return { kind: 'refused', code: became?.kind === 'not-done' ? became.failure.code : null };
}

export const askAgent = async (input: Sent<AgentPromptInput>) => endedOf(await offerAndPress('agent_prompt', input));
export const answerRequest = async (input: Sent<RequestAnswerInput>) => endedOf(await offerAndPress('request_answer', input));
export const chooseForAgent = async (input: Sent<AgentChoiceInput>) => endedOf(await offerAndPress('agent_choice', input));

/** Whose act an end follows from: a press of the person, or something that happened with nobody asking for it. */
export type EndedBy = 'person' | 'nobody';

/**
 * An agent that goes on after it was asked to end is ended at once only where a person pressed. Any
 * other stays marked as ending: the app gives it no request, and ends it for good with the page, the
 * window or Atlas.
 */
export async function endConversation(conversation: string, by: EndedBy, keeps: AgentEndInput['keeps'] = 'nothing'): Promise<Ended<null>> {
  const end = async (how: AgentEndInput['how']) => endedOf(await offerAndPress('agent_end', { conversation, keeps, how }));
  const asked = await end('asked');
  return by === 'person' && asked.kind === 'refused' && asked.code === null ? end('at-once') : asked;
}

export type StartOffered = { kind: 'offered'; conversation: string; begin: () => Promise<Ended<null>> } | { kind: 'refused'; code: string };

/** The conversation has its name before its program starts, so whoever lets go meanwhile can end it. */
export async function offerStart(input: Sent<AgentStartInput>): Promise<StartOffered> {
  const offered = await offer('agent_start', input);
  if (offered.kind === 'failed') return { kind: 'refused', code: offered.failure.code };
  const start = offered.value;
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

/** What this window held before its page was loaded again, or why nobody could say. */
export type LeftBehind = { kind: 'told'; conversation: string | null } | { kind: 'refused'; code: string };

/** The one look back of this page. A look that failed is taken again by the next start. */
let lookingBack: Promise<LeftBehind> | null = null;

/**
 * The conversation that this window held before its page was loaded again, where it is the one the
 * screen wants and its program still runs. The others are ended, once: no screen would show them.
 */
export async function takeLeftBehind(window: string, wanted: Wanted | null): Promise<LeftBehind> {
  if (lookingBack !== null) {
    const looked = await lookingBack;
    return looked.kind === 'refused' ? looked : { kind: 'told', conversation: null };
  }
  lookingBack = lookBack(window, wanted);
  const looked = await lookingBack;
  if (looked.kind === 'refused') lookingBack = null;
  return looked;
}

async function lookBack(window: string, wanted: Wanted | null): Promise<LeftBehind> {
  const held = await call('agent_conversations', {});
  if (held.kind === 'failed') return { kind: 'refused', code: held.failure.code };
  const left = held.value.filter((one) => one.window === window && !heldHere.has(one.conversation));
  const taken = left.find((one) => wanted !== null && one.stands !== 'no-program' && one.fix === null
    && one.runtime === wanted.runtimeId && one.vaultPath === wanted.vaultRoot
    && (wanted.session === null || one.session === wanted.session))?.conversation ?? null;
  if (taken !== null) heldHere.add(taken);
  await Promise.all(left.filter(({ conversation }) => conversation !== taken).map(({ conversation }) => endConversation(conversation, 'nobody')));
  return { kind: 'told', conversation: taken };
}
