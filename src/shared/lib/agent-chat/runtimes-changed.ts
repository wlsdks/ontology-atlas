/**
 * Atlas installed or signed in an agent, so detection now answers differently. A screen that keeps
 * its own detection (the map dock's list of agents) listens and asks again, and a dock waiting with
 * no agent opens the chat. In memory, within this window.
 */
const listeners = new Set<() => void>();

export function announceAcpRuntimesChanged(): void {
  for (const listener of [...listeners]) listener();
}

export function onAcpRuntimesChanged(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
