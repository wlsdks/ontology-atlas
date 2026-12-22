/**
 * The request a folder's Unverified conversation sends next, held outside the screens that show
 * it. A panel remembers only the last nonce it sent, so every request of the app session takes its
 * nonce from here: two screens counting on their own would reuse one, and the panel would leave
 * the second request unsent.
 */
export interface ConversationRequest {
  text: string;
  nonce: number;
  /** The one conversation that may send it; null while any tool of the folder may. */
  keepKey: string | null;
}

const requests = new Map<string, ConversationRequest>();
const listeners = new Set<() => void>();
let lastNonce = 0;

function tell() {
  listeners.forEach((listener) => listener());
}

export const conversationRequests = {
  subscribe(listener: () => void) {
    listeners.add(listener);
    return () => {
      listeners.delete(listener);
    };
  },
  read: (rootPath: string | null): ConversationRequest | null => (rootPath === null ? null : requests.get(rootPath) ?? null),
  ask(rootPath: string, text: string, keepKey: string | null = null): ConversationRequest {
    lastNonce += 1;
    const request = { text, nonce: lastNonce, keepKey };
    requests.set(rootPath, request);
    tell();
    return request;
  },
  /** Takes back a request that has not started, or lets go of one that has. */
  drop(rootPath: string, nonce: number) {
    if (requests.get(rootPath)?.nonce !== nonce) return;
    requests.delete(rootPath);
    tell();
  },
  /** The nonces go on counting: a panel that outlives the reset still remembers the last one. */
  reset() {
    requests.clear();
    tell();
  },
};
