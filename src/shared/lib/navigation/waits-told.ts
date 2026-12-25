/** Whether the person wants a notice of a session that waits, for Rust, which sends it with no page open. */
let told = false;
const listeners = new Set<() => void>();

export const waitsAreTold = (): boolean => told;

export function setWaitsTold(next: boolean): void {
  if (next === told) return;
  told = next;
  for (const listener of [...listeners]) listener();
}

export function subscribeWaitsTold(listener: () => void): () => void {
  listeners.add(listener);
  return () => void listeners.delete(listener);
}
