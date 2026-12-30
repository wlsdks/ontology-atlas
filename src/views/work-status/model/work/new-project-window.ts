import { useSyncExternalStore } from 'react';

import type { NewProjectNow, NewProjectSeen, NewProjectWanted } from '@/shared/contract/git-history';
import { lookForProject, makeProject, type NewProjectRefusal, projectStanding, stopCloning } from '@/shared/lib/new-project/new-project-link';

export type NewProjectKind = NewProjectWanted['kind'];

export interface NewProjectState {
  kind: NewProjectKind;
  isOpen: boolean;
  typed: string;
  /** Where it would go, as the person sees it. */
  seen: NewProjectSeen | null;
  /** From the press until its end. */
  isMaking: boolean;
  /** Of a clone under way, how much came; of one that failed, what Git said and what stayed. */
  now: NewProjectNow | null;
  refusal: NewProjectRefusal | null;
  /** The folder of one that is there and that Work has not taken into its list yet. */
  made: string | null;
}

const CLOSED: NewProjectState = { kind: 'clone', isOpen: false, typed: '', seen: null, isMaking: false, now: null, refusal: null, made: null };

let state = CLOSED;
/** The newest look: an older one answers nothing. */
let looks = 0;
const listeners = new Set<() => void>();
const subscribe = (listener: () => void) => {
  listeners.add(listener);
  return () => void listeners.delete(listener);
};
function set(change: Partial<NewProjectState>) {
  state = { ...state, ...change };
  for (const listener of [...listeners]) listener();
}

const wanted = (): NewProjectWanted | null => {
  const typed = state.typed.trim();
  if (typed === '') return null;
  return state.kind === 'clone' ? { kind: 'clone', address: typed } : { kind: 'empty', name: typed };
};

async function look(): Promise<NewProjectSeen | null> {
  const mine = ++looks;
  const read = await lookForProject(wanted());
  if (read.kind !== 'ok') return null;
  if (mine === looks) set({ seen: read.value });
  return read.value;
}

async function readStanding() {
  const read = await projectStanding();
  if (read.kind === 'ok') set({ now: read.value });
}

/**
 * The window that clones or makes a project. It is kept beside the screen, so that a list that folds away or another screen loses neither what
 * was typed nor a clone under way.
 */
export const newProjectWindow = {
  read: () => state,
  open: (kind: NewProjectKind) => {
    if (state.isMaking) return set({ isOpen: true });
    looks += 1;
    set({ ...CLOSED, kind, isOpen: true, made: state.made });
  },
  /** While one is being made only its end or a Stop closes it. */
  close: () => {
    if (!state.isMaking) set({ isOpen: false });
  },
  type: (typed: string) => set({ typed, refusal: null }),
  look: () => void (state.isMaking || look()),
  refuse: (refusal: NewProjectRefusal | null) => set({ refusal }),
  readStanding,
  stop: () => void stopCloning(),
  /** Makes it in the folder the person saw. Where another place would be taken by now it only shows that one. */
  make: async () => {
    const asked = wanted();
    if (state.isMaking || asked === null) return;
    const shownPlace = state.seen?.place ?? null;
    set({ isMaking: true, refusal: null, now: null });
    const refused = (refusal: NewProjectRefusal) => set({ isMaking: false, refusal });
    const found = await look();
    if (found === null) return refused('notLooked');
    if (found.folder === null) return refused(found.cannot ? `new-project-${found.cannot}` : 'new-project-no-place');
    if (found.place !== shownPlace) return refused('new-project-place-changed');
    const made = await makeProject(asked, found.folder);
    if ('folder' in made) return set({ isMaking: false, isOpen: false, made: made.folder });
    await readStanding();
    refused(made.refusal);
  },
  /** Work has it in its list. */
  taken: () => set({ made: null }),
};

export const useNewProjectWindow = (): NewProjectState => useSyncExternalStore(subscribe, newProjectWindow.read, () => CLOSED);
