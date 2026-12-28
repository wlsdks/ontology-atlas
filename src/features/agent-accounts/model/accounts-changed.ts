/** A press changed the list of accounts, so what shows it elsewhere on the screen reads it anew. */
const listeners = new Set<() => void>();

export function announceAccountsChanged(): void {
  for (const listener of [...listeners]) listener();
}

export function onAccountsChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
