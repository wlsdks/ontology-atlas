import { createConnectorStore, type ConnectorStore } from './connector-store';

/** The connector store over a string in memory, `seed` as the file's text (null: no file yet). */
export function createMemoryConnectorStore(seed: string | null = null): ConnectorStore {
  let text = seed;
  return createConnectorStore({
    read: async () => text,
    write: async (next) => {
      text = next;
    },
  });
}
