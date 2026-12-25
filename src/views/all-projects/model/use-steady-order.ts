import { useEffect, useState } from 'react';

import type { OpenProject } from '@/shared/contract/projects-folder';

import { inOrder, type Doing } from './project-doing';

const which = (projects: readonly OpenProject[]) => projects.map(({ path }) => path).join('\0');

/**
 * `projects` with who waits first, as it was when the person came: while they look, nothing changes its place, so
 * no press meets another project than the one it aimed at. Put in order again when they come back to the window or
 * when others are open.
 */
export function useSteadyOrder(projects: readonly OpenProject[], doing: ReadonlyMap<string, Doing>): readonly OpenProject[] {
  const [seen, setSeen] = useState(0);
  const [kept, setKept] = useState({ of: '', seen, order: [] as readonly string[] });
  useEffect(() => {
    const again = () => {
      if (document.visibilityState !== 'hidden') setSeen((before) => before + 1);
    };
    document.addEventListener('visibilitychange', again);
    return () => document.removeEventListener('visibilitychange', again);
  }, []);
  const of = which(projects);
  let { order } = kept;
  if (kept.of !== of || kept.seen !== seen) {
    order = inOrder(projects, doing).map(({ path }) => path);
    setKept({ of, seen, order });
  }
  const byPath = new Map(projects.map((project) => [project.path, project]));
  return order.flatMap((path) => byPath.get(path) ?? []);
}
