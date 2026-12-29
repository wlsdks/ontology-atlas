import { useSyncExternalStore } from 'react';
import { useRouterState } from '@tanstack/react-router';

/**
 * The project each step of the history was made in, by the router's number of the step. An address of Git
 * names a branch or a commit and not its repository, so a step back over a change of project has to know it.
 * For as long as the page stands: after a reload the steps are of the project that is open.
 */
const projects = new Map<number, string>();
const listeners = new Set<() => void>();
const tell = () => listeners.forEach((listener) => listener());
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};

interface Step {
  state: { __TSR_index?: number };
}
export const numberOfStep = ({ state }: Step): number => state.__TSR_index ?? 0;

export const projectOfStep = (step: number): string | null => projects.get(step) ?? null;

export function nameProjectOfStep(step: number, project: string | null): void {
  if (project === null) projects.delete(step);
  else projects.set(step, project);
  tell();
}

/** A new step takes the place of every one that was ahead. */
export function forgetStepsFrom(step: number): void {
  for (const known of [...projects.keys()]) if (known >= step) projects.delete(known);
}

/** The step on show was made in another project than `project`, which is on its way out or could not be left. */
export function useIsStepOfAnother(project: string | null): boolean {
  const step = useRouterState({ select: ({ location }) => numberOfStep(location) });
  const made = useSyncExternalStore(subscribe, () => projectOfStep(step), () => null);
  return project !== null && made !== null && made !== project;
}
