import { useCallback, useSyncExternalStore } from 'react';

import type { ModelsOffer } from '../talk/models-of-talk';
import { modelsTold } from '../talk/models-told';
import { pageTalkWire } from '../talk/page-talk-wire';
import { talkProgramOf } from '../talk/program-of-talk';
import type { TalkSessionChoices } from './talk-session-choices';

/** One model of an agent; `id` null is the agent as the person set it up. */
export interface OfferedAnswer {
  id: string | null;
  /** `null` where nobody knows which model that is. */
  name: string | null;
  /** The one that answers where none is named. */
  isDefault: boolean;
}

/** The model the program takes by itself stands once, under its own name where the program told it. */
function answersOf({ models, answers }: Pick<ModelsOffer, 'models' | 'answers'>): OfferedAnswer[] {
  const named = models.map(({ id, name }) => ({ id: id === answers?.id ? null : id, name, isDefault: id === answers?.id }));
  return named.some(({ isDefault }) => isDefault) ? named : [{ id: null, name: answers?.name ?? null, isDefault: true }, ...named];
}

/** The models another agent can be talked to with, before a conversation with it stands. */
export function answersOfRuntime(runtimeId: string, folder: string | null): OfferedAnswer[] {
  const program = talkProgramOf(runtimeId);
  return program === null ? [{ id: null, name: null, isDefault: true }] : answersOf(modelsTold.read(program, folder));
}

/**
 * Those of the conversation on the screen, and which one of them answers. One that runs with a chosen model
 * keeps it, so there the program's own is a model like any other.
 */
export function answersOfTalk({ models, answers, currentModelId }: TalkSessionChoices): { rows: OfferedAnswer[]; current: OfferedAnswer | null } {
  const unnamed = models.find(({ name }) => name === '');
  const listed = models.filter((model) => model !== unnamed);
  const isOfTheProgram = (id: string | null) => id === unnamed?.id || (unnamed !== undefined && id === answers?.id);
  const rows = unnamed ? answersOf({ models: listed, answers }) : listed.map(({ id, name }) => ({ id, name, isDefault: id === answers?.id }));
  const current = rows.find(({ id }) => (isOfTheProgram(currentModelId) ? id === null : id === currentModelId)) ?? null;
  return { rows, current };
}

/** What the programs told of their models, drawn anew as one tells it; `ask` once a person looks for one, `isKnown` once it answered. */
export function useModelsTold(folder: string | null, runtimeIds: readonly string[]): { ask: () => void; isKnown: (runtimeId: string) => boolean } {
  useSyncExternalStore(modelsTold.subscribe, modelsTold.snapshot, modelsTold.snapshot);
  const ids = runtimeIds.join('\n');
  const ask = useCallback(() => {
    if (folder === null) return;
    for (const program of new Set(ids.split('\n').map(talkProgramOf))) {
      if (program !== null) void modelsTold.ask(pageTalkWire, program, folder);
    }
  }, [folder, ids]);
  const isKnown = (runtimeId: string) => {
    const program = talkProgramOf(runtimeId);
    return folder === null || program === null || modelsTold.isKnown(program, folder);
  };
  return { ask, isKnown };
}
