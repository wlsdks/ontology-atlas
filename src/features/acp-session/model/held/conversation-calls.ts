import type { AgentChoiceInput, AgentEndInput, AgentPromptInput, AgentStartInput, ConversationHeld, ConversationsActs, ConversationsStreams, RequestAnswerInput } from '@/shared/contract/conversations';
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
  let asked = await end('asked');
  // It waited for a start, which gave the conversation another agent than the one it was offered for.
  if (asked.kind === 'refused' && asked.code === 'target-changed') asked = await end('asked');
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
  opens: 'blank' | { session: string | null };
}

/** A conversation that went on, with when its open turn began by this page's clock. */
export interface WentOn extends ConversationHeld {
  turnBeganAt: number | null;
}

/** What this window held before its page was loaded again and no screen has taken since. */
let left: readonly WentOn[] = [];

const isSameChat = (one: ConversationHeld, other: ConversationHeld) => one.runtime === other.runtime && one.vaultPath === other.vaultPath;

const endAll = (them: readonly ConversationHeld[]) => Promise.all(them.map(({ conversation }) => endConversation(conversation, 'nobody')));

/** The one look back of this page. A look that failed is taken again by the next that asks. */
let lookingBack: Promise<{ kind: 'told' } | { kind: 'refused'; code: string }> | null = null;

/**
 * The agents that went on in the app while this window's page was loaded again: one of each program in
 * the open folder, for a screen to take. The others are ended: no screen would show them.
 */
export async function lookBack(ownWindow: () => string, vaultRoot: string | null): Promise<{ kind: 'told'; left: readonly WentOn[] } | { kind: 'refused'; code: string }> {
  lookingBack ??= call('agent_conversations', {}).then(async (held) => {
    if (held.kind === 'failed') return { kind: 'refused', code: held.failure.code };
    const mine = held.value.filter((one) => one.window === ownWindow() && !heldHere.has(one.conversation));
    const wentOn = mine.filter((one) => one.stands !== 'no-program' && one.fix === null);
    const kept = wentOn.filter((one, at) => wentOn.findIndex((other) => isSameChat(other, one)) === at);
    const now = Date.now();
    left = kept.map((one) => ({ ...one, turnBeganAt: one.worksForMs === null ? null : now - one.worksForMs }));
    await endAll(mine.filter((one) => !kept.includes(one)));
    return { kind: 'told' };
  });
  const looked = await lookingBack;
  if (looked.kind === 'refused') {
    lookingBack = null;
    return looked;
  }
  const elsewhere = left.filter(({ vaultPath }) => vaultPath !== vaultRoot);
  left = left.filter((one) => !elsewhere.includes(one));
  await endAll(elsewhere);
  return { kind: 'told', left };
}

/** What this window held before its page was loaded again, or why nobody could say. */
export type LeftBehind = { kind: 'told'; goesOn: WentOn | null } | { kind: 'refused'; code: string };

/**
 * The conversation that this window held before its page was loaded again, where it is the one the
 * screen wants. Another one of the same program is ended: the screen would have shown it.
 */
export async function takeLeftBehind(ownWindow: () => string, { runtimeId, vaultRoot, opens }: Wanted): Promise<LeftBehind> {
  const looked = await lookBack(ownWindow, vaultRoot);
  if (looked.kind === 'refused') return looked;
  const mine = left.find(({ runtime }) => runtime === runtimeId);
  if (!mine) return { kind: 'told', goesOn: null };
  left = left.filter((one) => one !== mine);
  if (opens !== 'blank' && (opens.session === null || opens.session === mine.session)) return { kind: 'told', goesOn: mine };
  await endConversation(mine.conversation, 'nobody');
  return { kind: 'told', goesOn: null };
}
