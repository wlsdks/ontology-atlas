import { useEffect, useSyncExternalStore } from 'react';

import type { RulesListUnread, SavedRules, SavedRulesVersion, UsualRules } from '@/shared/contract/new-tasks';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';

import type { StartedTask } from './started-work-link';
import { deleteRuleVersion, savedRuleVersions, saveRuleVersion, setUsualRules } from './tauri-started-work-link';

/** What was last told of each project, by the folder it was asked with. Harness and Work read the same answer. */
const told = new Map<string, SavedRules | null>();
/** Why nothing was told of a project whose list of versions is there. */
const unread = new Map<string, RulesListUnread>();
/** The newest ask of each project: an answer a later one overtook says what was saved before. */
const asks = new Map<string, number>();

export async function readSavedRules(project: string): Promise<void> {
  const turn = (asks.get(project) ?? 0) + 1;
  asks.set(project, turn);
  const reply = await savedRuleVersions(project);
  if (asks.get(project) !== turn) return;
  told.set(project, reply.kind === 'ok' && reply.value.kind === 'read' ? reply.value.rules : null);
  if (reply.kind === 'ok' && reply.value.kind === 'unread') unread.set(project, reply.value.why);
  else unread.delete(project);
  notifyPreferenceChange();
}

/** A task that starts takes a version, on whatever screen the versions stand. */
export const readSavedRulesAgain = () => { for (const project of told.keys()) void readSavedRules(project); };

async function pressed<T>(project: string, press: Promise<{ kind: string; value?: T }>): Promise<T | null> {
  const answer = await press;
  await readSavedRules(project);
  return answer.kind === 'ok' ? (answer.value ?? null) : null;
}

/** The number the rules of the folder are saved as; `null` where nothing was saved. */
export async function saveRules(project: string): Promise<number | null> {
  const became = (await pressed(project, saveRuleVersion(project)))?.[0];
  return became?.kind === 'done' ? became.did.number : null;
}

/** False where nothing changed. */
export async function takeRulesFor(project: string, model: string, usual: UsualRules): Promise<boolean> {
  return (await pressed(project, setUsualRules(project, model, usual)))?.[0]?.kind === 'done';
}

export async function deleteRules(project: string, number: number): Promise<boolean> {
  return (await pressed(project, deleteRuleVersion(project, number)))?.[0]?.kind === 'done';
}

const nothingTold = () => undefined;

/** The versions of `project`, asked anew as a screen comes to need them; `null` where none can be read, `undefined` until the first answer. */
export function useSavedRules(project: string | null, stamp: unknown = null): SavedRules | null | undefined {
  useEffect(() => {
    if (project !== null) void readSavedRules(project);
  }, [project, stamp]);
  return useSyncExternalStore(subscribeToPreferenceChange, () => (project === null ? null : told.get(project)), nothingTold);
}

export const useWhyRulesUnread = (project: string | null): RulesListUnread | null =>
  useSyncExternalStore(subscribeToPreferenceChange, () => (project === null ? null : (unread.get(project) ?? null)), () => null);

export const usualVersionOf = (rules: SavedRules, model: string | null): SavedRulesVersion | null =>
  (model === null ? undefined : rules.versions.find(({ usualOf }) => usualOf.includes(model))) ?? null;

/** The version a person is asked about once a task that tried it is over; `null` where it is the usual one or they answered. */
export function versionToAskAbout(rules: SavedRules | null | undefined, task: StartedTask | null): number | null {
  if (!rules || task === null) return null;
  const { model, rules: tried } = task;
  if (model === null || tried === null || tried.refused !== null) return null;
  const version = rules.versions.find(({ number }) => number === tried.version);
  return version && ![...version.usualOf, ...version.answeredFor].includes(model) ? version.number : null;
}
