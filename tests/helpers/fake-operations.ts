import type { Became, Offer, Step } from '@/shared/lib/atlas-client/act';
import type { Acts, Failed, Operations, Streams } from '@/shared/lib/atlas-client/call';

/** What Rust can answer under a name: the operation's output, or a refusal with one of its codes. */
export type AnswerOf<Name extends keyof Operations> = Operations[Name]['output'] | { refused: Failed<Operations[Name]['code'] | SharedRustCode> };

/** The codes every operation can be refused with, which its own row does not repeat. */
type SharedRustCode = Exclude<Failed['code'], 'bridge-broken'>;

/** Operations a test answers in place of Rust. An answer Rust cannot give does not compile. */
export type OperationFakes = { [Name in keyof Operations]?: (input: Operations[Name]['input']) => AnswerOf<Name> | Promise<AnswerOf<Name>> };

type Refusal<Name extends keyof Acts> = { refused: Failed<Acts[Name]['code'] | SharedRustCode> };

/** What a test says of an act: what its offer shows, and what became of each target once it is pressed. */
export interface ActFake<Name extends keyof Acts> {
  offer: (input: Acts[Name]['input']) => { shown: Acts[Name]['shown'] } | Refusal<Name>;
  press: (tell: (step: Step<Name>) => void) => Became<Name>[] | Refusal<Name> | Promise<Became<Name>[] | Refusal<Name>>;
}

/** Acts a test carries out in place of Rust. An ending Rust cannot give does not compile. */
export type ActFakes = { [Name in keyof Acts]?: ActFake<Name> };

/** What a test says of a stream: `tell` sends what its owner would, now or later, and `end` ends it. */
export interface StreamFake<Name extends keyof Streams> {
  open: (input: Streams[Name]['input'], tell: { snapshot: (snapshot: Streams[Name]['snapshot']) => void; item: (item: Streams[Name]['item']) => void; end: () => void }) => { refused: Failed<Streams[Name]['code'] | SharedRustCode> } | void;
}

/** Streams a test tells in place of Rust. An item Rust cannot send does not compile. */
export type StreamFakes = { [Name in keyof Streams]?: StreamFake<Name> };

type AnyStreamFake = { open: (input: unknown, tell: object) => unknown };
type StreamAsk = { ask: 'open'; input: unknown; frames: { onmessage: (frame: unknown) => void } } | { ask: 'acknowledge' } | { ask: 'close' };

/** Each frame has its place, as Rust numbers them. No body here is so large that it comes in parts. */
function tellStream(fake: AnyStreamFake, asked: StreamAsk): unknown {
  if (asked.ask !== 'open') return asked.ask === 'acknowledge' ? true : null;
  let at = 0;
  const send = (frame: object) => asked.frames.onmessage(frame);
  const tell = {
    snapshot: (body: unknown) => send({ kind: 'snapshot', at: (at += 1), body }),
    item: (body: unknown) => send({ kind: 'item', at: (at += 1), body }),
    end: () => send({ kind: 'end' }),
  };
  return fake.open(asked.input, tell) ?? null;
}

type AnyActFake = { offer: (input: unknown) => object; press: (tell: (step: unknown) => void) => unknown };
type Asked = { ask: 'offer'; input: unknown } | { ask: 'press'; id: string; steps: { onmessage: (step: unknown) => void } };

let offersMade = 0;

/** An offer is pressed by the id it was given, as Rust gives each a new one. */
function answerOf(act: string, fake: AnyActFake, asked: Asked): unknown {
  if (asked.ask === 'press') return fake.press((step) => asked.steps.onmessage(step));
  const offered = fake.offer(asked.input);
  if ('refused' in offered) return offered;
  offersMade += 1;
  return { act, id: `offer-${offersMade}`, ...offered } as Offer<keyof Acts>;
}

const unstubbed = (command: string): Promise<unknown> => Promise.reject(new Error(`unstubbed native command: ${command}`));

/** An `invoke` that answers `fakes` as Rust does, and hands any other command to `other`. */
export const invokeOf = (fakes: OperationFakes & ActFakes & StreamFakes, other: (command: string, input: unknown) => unknown = unstubbed) =>
  async (command: string, input?: unknown): Promise<unknown> => {
    if (!Object.hasOwn(fakes, command)) return other(command, input);
    const fake = (fakes as Record<string, ((input: unknown) => unknown) | AnyActFake | AnyStreamFake>)[command]!;
    const answer = await (typeof fake === 'function' ? fake(input) : 'open' in fake ? tellStream(fake, input as StreamAsk) : answerOf(command, fake, input as Asked));
    if (typeof answer === 'object' && answer !== null && 'refused' in answer) throw answer.refused;
    return answer;
  };
