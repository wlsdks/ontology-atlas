import type { TalkProgramId } from '@/shared/lib/agent-chat/talk/talk-program';

import { modelsOffered, OFFERED_UNASKED, tellsItsModels, type ModelsOffer } from './models-of-talk';
import type { TalkWire } from './talk-contract';

/** What each program last told of its models, for every panel on a folder: asked in one, it is known in the next. */
let told: ReadonlyMap<string, ModelsOffer> = new Map();
const listeners = new Set<() => void>();
const keyOf = (program: TalkProgramId, folder: string) => `${program}\u0000${folder}`;

function note(key: string, offer: ModelsOffer | null): void {
  const next = new Map(told);
  if (offer === null) next.delete(key);
  else next.set(key, offer);
  told = next;
  listeners.forEach((listener) => listener());
}

export const modelsTold = {
  read: (program: TalkProgramId, folder: string | null): ModelsOffer =>
    (folder === null ? undefined : told.get(keyOf(program, folder))) ?? OFFERED_UNASKED[program],
  /** Whether the program said it, where it has to be asked. */
  isKnown: (program: TalkProgramId, folder: string): boolean => !tellsItsModels(program) || told.has(keyOf(program, folder)),
  subscribe: (listener: () => void): (() => void) => {
    listeners.add(listener);
    return () => void listeners.delete(listener);
  },
  /** Asks only once a person looks for a model: a panel that is only looked at starts nothing. */
  ask: async (wire: Pick<TalkWire, 'models'>, program: TalkProgramId, folder: string): Promise<void> => {
    if (!tellsItsModels(program)) return;
    const answer = await wire.models(program, folder);
    // Another account may be signed in by now, of which nothing is known then.
    note(keyOf(program, folder), answer === 'not-told' ? null : modelsOffered(answer));
  },
  /** Another object once anything was told. */
  snapshot: (): unknown => told,
  forget: (): void => void (told = new Map()),
};
