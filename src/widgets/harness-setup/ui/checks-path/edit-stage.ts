import type { ReactNode } from 'react';

/** One hook of an agent's tool, as Edit lists it. */
export interface EditHook {
  /** The key a problem's Show opens it by. */
  id: string;
  name: string;
  file: string;
  when: string;
  title?: string;
  /** A script that is missing, a hook in two files: what the row has to say beside its name. */
  marks: ReactNode;
  detail: () => ReactNode;
}

export interface EditSection {
  /** `hooks` run after an edit or an answer; `otherHooks` at any other event. */
  id: 'hooks' | 'otherHooks';
  hooks: readonly EditHook[];
  /** What a settings file that could not be read in full has to say. */
  notes: ReactNode;
}

/** Edit's contents, which the hook lists the other tabs share are the source of. */
export interface EditStage {
  sections: readonly EditSection[];
  /** Lines over the sections: hooks from outside the repository, a filter that leaves none. */
  lead: ReactNode;
  /** The other settings files are still being read. */
  reading: ReactNode;
  count: number;
  empty: boolean;
  /** The open hook, which a problem's Show opens from outside the stage. */
  openKey: string | null;
  onOpen: (key: string | null) => void;
}
