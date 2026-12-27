import type { OpeningRequest } from '../ui/chat-panel/chat-panel-props';

/** What became of each door's request, and which panel shows the person that one was not sent. */

/** Sent or taken back: a host may go on passing one, to this panel or to the next tool's. */
const spent = new Set<number>();
const sent = new Set<number>();
/** What each screen calls the request it passed. */
const names = new Map<number, string>();
const failedIn = new Map<string, number>();
/** The person read that nothing was sent: only their next press in that same panel may send it. */
const stoppedIn = new Map<string, number>();

export const openingLedger = {
  isSpent: (nonce: number) => spent.has(nonce),
  /** False when it was sent or taken back before. */
  spend(nonce: number): boolean {
    if (spent.has(nonce)) return false;
    spent.add(nonce);
    names.delete(nonce);
    return true;
  },
  send(nonce: number) {
    openingLedger.spend(nonce);
    sent.add(nonce);
  },
  /** Its turn was cut off, so it may be sent once more, under the name it had. */
  reopen(nonce: number, named: string) {
    spent.delete(nonce);
    sent.delete(nonce);
    names.set(nonce, named);
  },
  isSent: (nonce: number) => sent.has(nonce),
  name(nonce: number, named: string | undefined) {
    if (!spent.has(nonce)) names.set(nonce, named ?? '');
  },
  nameOf: ({ nonce, shown, text }: OpeningRequest): string => names.get(nonce) ?? shown ?? text,
  fail: (key: string, nonce: number) => failedIn.set(key, nonce),
  stop: (key: string, nonce: number) => stoppedIn.set(key, nonce),
  /** The panel is starting its agent again for the request. */
  retry(key: string) {
    failedIn.delete(key);
    stoppedIn.delete(key);
  },
  showsUnsent: (key: string, nonce: number) => failedIn.get(key) === nonce || stoppedIn.get(key) === nonce,
  stopped: (key: string, nonce: number) => stoppedIn.get(key) === nonce,
  stoppedElsewhere: (key: string, nonce: number) =>
    [...stoppedIn].some(([other, stopped]) => other !== key && stopped === nonce),
  /** The panel is gone, and with it the one place a request stopped there could be sent from. */
  forget(key: string): number | null {
    const stopped = stoppedIn.get(key) ?? null;
    failedIn.delete(key);
    stoppedIn.delete(key);
    return stopped !== null && openingLedger.spend(stopped) ? stopped : null;
  },
  /** For tests, whose cases use the same numbers again. The app never does, and must not forget one it sent. */
  reset() {
    for (const known of [spent, sent, names, failedIn, stoppedIn]) known.clear();
  },
};
