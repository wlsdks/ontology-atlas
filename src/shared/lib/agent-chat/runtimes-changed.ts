/**
 * Atlas installed or signed in an agent, so detection now answers differently. A screen that keeps
 * its own detection (the map dock's list of agents) listens and asks again, and a dock waiting with
 * no agent opens the chat. In memory, within this window.
 *
 * `signedIn` names the agent whose sign-in Atlas itself just saw work, so a listener does not take one
 * silent sign-in check for a sign-in that is missing.
 */
type Listener = (signedIn: string | null) => void;
const listeners = new Set<Listener>();

export function announceAcpRuntimesChanged(signedIn: string | null = null): void {
  for (const listener of [...listeners]) listener(signedIn);
}

/**
 * Agents asked every agent and this one is signed in, however that came about: a sign-in made in a
 * terminal is announced by nobody. Apart from the news above, which makes Agents ask.
 */
const readyListeners = new Set<(runtimeId: string) => void>();

export function announceAgentReady(runtimeId: string): void {
  for (const listener of [...readyListeners]) listener(runtimeId);
}

export function onAgentReady(listener: (runtimeId: string) => void): () => void {
  readyListeners.add(listener);
  return () => {
    readyListeners.delete(listener);
  };
}

export function onAcpRuntimesChanged(listener: Listener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}
