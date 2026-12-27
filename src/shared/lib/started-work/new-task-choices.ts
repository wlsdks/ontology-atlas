import { useEffect, useSyncExternalStore } from 'react';

import type { NewTaskSetting, NewTaskSettingsOutput } from '@/shared/contract/new-tasks';
import { notifyPreferenceChange, subscribeToPreferenceChange } from '@/shared/lib/preferences/preference-storage/preference-change-event';

import { keepNewTaskSetting, newTaskSettings, projectsWithNewTaskSettings, startNewTaskSettingsOver } from './tauri-started-work-link';

/** `failed`: the app gave no answer, so nothing is known of what is kept. */
export type ToldChoices = NewTaskSettingsOutput | { kind: 'failed' };

export type Keeping = { kind: 'kept'; undo: string } | { kind: 'not-kept'; isPrefixRefused: boolean };

/** What was last told of each project, by the folder it was asked with. Settings and the box on Work read the same answer. */
const told = new Map<string, ToldChoices>();
/** The newest ask of each project: an answer a later one overtook says what was kept before. */
const asks = new Map<string, number>();

export const toldChoices = (project: string | null): ToldChoices | null => (project === null ? null : (told.get(project) ?? null));

export async function readNewTaskChoices(project: string): Promise<void> {
  const turn = (asks.get(project) ?? 0) + 1;
  asks.set(project, turn);
  const reply = await newTaskSettings(project);
  if (asks.get(project) !== turn) return;
  told.set(project, reply.kind === 'ok' ? reply.value : { kind: 'failed' });
  notifyPreferenceChange();
}

/** Keeps one setting, puts it back, or undoes a keeping; both screens hear of it before the answer. */
export async function keepForNewTasks(project: string, setting: NewTaskSetting): Promise<Keeping> {
  const pressed = await keepNewTaskSetting(project, setting);
  await Promise.all([readNewTaskChoices(project), readHolders()]);
  const became = pressed.kind === 'ok' ? pressed.value[0] : undefined;
  if (became?.kind === 'done') return { kind: 'kept', undo: became.did.undo };
  const failure = pressed.kind === 'failed' ? pressed.failure : became?.kind === 'not-done' ? became.failure : null;
  return { kind: 'not-kept', isPrefixRefused: failure?.code === 'new-task-setting-prefix-refused' };
}

/**
 * Begins the file of every project anew, where it cannot be read at all. False where that was refused or nobody
 * can tell; a file that was not damaged after all is no failure, and the answer read here shows it.
 */
export async function startNewTasksOver(project: string): Promise<boolean> {
  const pressed = await startNewTaskSettingsOver();
  await Promise.all([readNewTaskChoices(project), readHolders()]);
  return pressed.kind === 'ok' && pressed.value[0]?.kind === 'done';
}

/** The projects a list on screen asks about, and those of them that hold a kept value. */
let listed: readonly string[] = [];
const NONE: readonly string[] = [];
let holders = NONE;
let holderAsks = 0;

async function readHolders(): Promise<void> {
  if (listed.length < 2) return;
  const turn = (holderAsks += 1);
  const reply = await projectsWithNewTaskSettings([...listed]);
  if (turn !== holderAsks) return;
  holders = reply.kind === 'ok' ? reply.value.repositoryPaths : NONE;
  notifyPreferenceChange();
}

const noHolders = () => NONE;

/** Which of `projects`, a list that keeps its identity, hold a kept value: asked once as the list comes up, and after each change. */
export function useProjectsWithSettings(projects: readonly string[]): readonly string[] {
  useEffect(() => {
    listed = projects;
    void readHolders();
    return () => {
      listed = NONE;
      holders = NONE;
      holderAsks += 1;
    };
  }, [projects]);
  return useSyncExternalStore(subscribeToPreferenceChange, () => holders, noHolders);
}

const nothingTold = () => null;

/** What stands for the new tasks of `project`, asked anew as a screen comes to need it; `null` until the first answer. */
export function useNewTaskChoices(project: string | null): ToldChoices | null {
  useEffect(() => {
    if (project !== null) void readNewTaskChoices(project);
  }, [project]);
  return useToldChoices(project);
}

/** The same, where another part of the screen asks. */
export const useToldChoices = (project: string | null): ToldChoices | null =>
  useSyncExternalStore(subscribeToPreferenceChange, () => toldChoices(project), nothingTold);

export interface ProjectOnWork {
  path: string;
  name: string;
  /** The ontology folder that was open then: with another one open this says nothing. */
  openFolder: string | null;
}

let onWork: ProjectOnWork | null = null;

/** The project the box on Work last stood for, which Settings shows first. */
export const projectOnWork = (): ProjectOnWork | null => onWork;
export function tellProjectOnWork(project: ProjectOnWork): void {
  onWork = project;
}
