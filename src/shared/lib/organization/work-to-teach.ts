/** What Organization hands to Teach the AI when a person starts a job from a work of the folder. */
export interface WorkToTeach {
  /** The work document's path without `.md`: what the job's file will name. */
  path: string;
  title: string;
  /** Its name and what is settled about it, one a line, then an empty line to type on; its name alone when nothing is. */
  text: string;
  /** What the sources disagree on, in the reader's words; `null` when nothing was left out. */
  leftOut: string | null;
}

declare module '@tanstack/react-router' {
  /** Beside the address `/teach?work=…`, so that a reload fills the same words without asking the folder again. */
  interface HistoryState {
    workToTeach?: Omit<WorkToTeach, 'path'> & { rootPath: string };
  }
}
