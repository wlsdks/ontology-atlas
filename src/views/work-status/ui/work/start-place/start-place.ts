/** A concept of the project's map that a new task is to change. */
export interface StartPlace {
  slug: string;
  title: string;
  /** From the top of the repository. */
  folder: string;
}
