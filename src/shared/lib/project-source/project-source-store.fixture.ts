import { createProjectSourceStore, type ProjectSourceStore } from "./project-source-store";

/** The project source store over a string in memory, `seed` as the file's text (null: no file yet). */
export function createMemoryProjectSourceStore(seed: string | null = null): ProjectSourceStore {
  let text = seed;
  return createProjectSourceStore({
    read: async () => text,
    write: async (next) => {
      text = next;
    },
  });
}
