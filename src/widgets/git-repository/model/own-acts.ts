import { nextCommitOf } from "./next-commit";

/** Acts of a person's own press under way in each folder, whatever screen they are on by then. */
const running = new Map<string, number>();

/** Runs an act that takes Git's lock, reads after it included, so the lock is not said to be another program's. */
export async function asOwnAct<T>(vaultPath: string, act: () => Promise<T>): Promise<T> {
  const count = (by: number) => running.set(vaultPath, (running.get(vaultPath) ?? 0) + by);
  count(1);
  try {
    return await act();
  } finally {
    count(-1);
  }
}

/** A commit counts until its result is on the screen. */
export const isOwnActRunning = (vaultPath: string): boolean => (running.get(vaultPath) ?? 0) > 0 || nextCommitOf(vaultPath).run !== null;
