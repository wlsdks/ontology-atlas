import type { Failed, Operations } from '@/shared/lib/atlas-client/call';

/** What Rust can answer under a name: the operation's output, or a refusal with one of its codes. */
export type AnswerOf<Name extends keyof Operations> = Operations[Name]['output'] | { refused: Failed<Operations[Name]['code'] | SharedRustCode> };

/** The codes every operation can be refused with, which its own row does not repeat. */
type SharedRustCode = Exclude<Failed['code'], 'bridge-broken'>;

/** Operations a test answers in place of Rust. An answer Rust cannot give does not compile. */
export type OperationFakes = { [Name in keyof Operations]?: (input: Operations[Name]['input']) => AnswerOf<Name> | Promise<AnswerOf<Name>> };

const unstubbed = (command: string): Promise<unknown> => Promise.reject(new Error(`unstubbed native command: ${command}`));

/** An `invoke` that answers `fakes` as Rust does, and hands any other command to `other`. */
export const invokeOf = (fakes: OperationFakes, other: (command: string, input: unknown) => unknown = unstubbed) =>
  async (command: string, input?: unknown): Promise<unknown> => {
    if (!Object.hasOwn(fakes, command)) return other(command, input);
    const answer = await (fakes as Record<string, (input: unknown) => unknown>)[command]!(input);
    if (typeof answer === 'object' && answer !== null && 'refused' in answer) throw answer.refused;
    return answer;
  };
