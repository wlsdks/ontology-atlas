import type { ActName, Failed, Operations } from '@/shared/lib/atlas-client/call';
import type { ActAsk, Ended, Offer } from '@/shared/lib/atlas-client/press';

/** What the page sends under a name. */
type AskOf<Name extends keyof Operations> = Name extends ActName ? ActAsk<Name> : Operations[Name]['input'];

/** What Rust can answer under a name: the operation's output, for an act its offer or its ends, or a refusal with one of its codes. */
export type AnswerOf<Name extends keyof Operations> =
  | (Name extends ActName ? Offer<Name> | Ended<Name>[] : Operations[Name] extends { output: infer Output } ? Output : never)
  | { refused: Failed<Operations[Name]['code'] | SharedRustCode> };

/** The codes every operation can be refused with, which its own row does not repeat. */
type SharedRustCode = Exclude<Failed['code'], 'bridge-broken'>;

/** Operations a test answers in place of Rust. An answer Rust cannot give does not compile. */
export type OperationFakes = { [Name in keyof Operations]?: (input: AskOf<Name>) => AnswerOf<Name> | Promise<AnswerOf<Name>> };

const unstubbed = (command: string): Promise<unknown> => Promise.reject(new Error(`unstubbed native command: ${command}`));

/** An `invoke` that answers `fakes` as Rust does, and hands any other command to `other`. */
export const invokeOf = (fakes: OperationFakes, other: (command: string, input: unknown) => unknown = unstubbed) =>
  async (command: string, input?: unknown): Promise<unknown> => {
    if (!Object.hasOwn(fakes, command)) return other(command, input);
    const answer = await (fakes as Record<string, (input: unknown) => unknown>)[command]!(input);
    if (typeof answer === 'object' && answer !== null && 'refused' in answer) throw answer.refused;
    return answer;
  };
