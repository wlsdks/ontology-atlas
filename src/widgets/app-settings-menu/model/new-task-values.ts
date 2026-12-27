import { useSyncExternalStore } from 'react';

import type { NewTaskChoices, NewTaskSetting } from '@/shared/contract/new-tasks';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';
import type { SettingPreference } from '@/shared/lib/settings/setting-preference';
import type { SettingValueName } from '@/shared/lib/settings/settings-entry';
import { keepForNewTasks, toldChoices, type KeptValue } from '@/shared/lib/started-work/new-task-choices';
import { startsTasks } from '@/shared/lib/started-work/starts-tasks';
import { homeShort } from '@/shared/lib/work-status/home-short';

import { newTaskProjects } from './new-task-project';

/** The three values a project keeps, by the kind Rust keeps each under. */
export type NewTaskValue = KeptValue;

/** Atlas's own way of each, which puts it back. */
const OWN_WAY = {
  'starting-point': { kind: 'starting-point', to: { kind: 'automatic' } },
  prefix: { kind: 'prefix', to: null },
  place: { kind: 'place', to: { kind: 'beside' } },
} satisfies Record<NewTaskValue, NewTaskSetting>;

const KEPT: Record<NewTaskValue, (choices: NewTaskChoices) => string | null> = {
  'starting-point': ({ startingPoint }) => startingPoint.kept?.branch.name ?? null,
  prefix: ({ prefix }) => prefix,
  place: ({ place }) => place.kept?.folder ?? null,
};

/** Why the last press on a value kept nothing, until the next one. */
export interface NotKept {
  project: string;
  value: NewTaskValue;
  isPrefixRefused: boolean;
}
let notKept: NotKept | null = null;
const lastNotKept = (): NotKept | null => notKept;
const none = () => null;
export const useNotKept = (): NotKept | null => useSyncExternalStore(subscribeToPreferenceChange, lastNotKept, none);

/** What is kept for the project on show; `null` before it is told, and where nothing can be. */
export function shownChoices(): NewTaskChoices | null {
  const told = toldChoices(newTaskProjects().shown?.path ?? null);
  return told?.kind === 'read' ? told.settings : null;
}

export const useShownChoices = (): NewTaskChoices | null => useSyncExternalStore(subscribeToPreferenceChange, shownChoices, none);

/** Keeps `setting` for the project on show and says whether it is kept. */
export async function keepShown(value: NewTaskValue, setting: NewTaskSetting): Promise<boolean> {
  const project = newTaskProjects().shown?.path;
  if (project === undefined) return false;
  forgetNotKept();
  const kept = await keepForNewTasks(project, setting);
  if (kept.kind === 'not-kept') {
    notKept = { project, value, isPrefixRefused: kept.isPrefixRefused };
    notifyPreferenceChange();
  }
  return kept.kind === 'kept';
}

export function forgetNotKept(): void {
  if (notKept === null) return;
  notKept = null;
  notifyPreferenceChange();
}

export const putBack = (value: NewTaskValue): void => void keepShown(value, OWN_WAY[value]);

/** One value of the project on show, as a row's mark, its reset and the Changed list read it. */
export function newTaskPreference(value: NewTaskValue): SettingPreference {
  const read = () => {
    const choices = shownChoices();
    return choices && KEPT[value](choices);
  };
  return {
    isChanged: () => startsTasks() && read() !== null,
    reset: () => putBack(value),
    subscribe: subscribeToPreferenceChange,
    value: { read, fallback: null },
  };
}

/** Names Atlas's own way by `ownWayKey`, and a kept value by itself. */
export const newTaskValueName = (ownWayKey: string) => (value: unknown): SettingValueName | null => {
  if (typeof value !== 'string') return value === null ? { key: ownWayKey } : null;
  return { text: homeShort(value) };
};

/** The project whose values the rows hold. */
export const shownProjectName = (): string | null => newTaskProjects().shown?.name ?? null;
