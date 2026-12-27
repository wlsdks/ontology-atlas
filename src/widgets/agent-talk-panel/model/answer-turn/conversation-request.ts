import { nextRequestNonce } from '../request-nonce';

/** The request a folder's Unverified conversation sends next, held outside the screens that show it. */
export interface ConversationRequest {
  text: string;
  /** The one line the conversation shows for it; the agent receives `text`. */
  shown: string;
  nonce: number;
  /** The one conversation that may send it; null while any tool of the folder may. */
  keepKey: string | null;
}

const requests = new Map<string, ConversationRequest>();
const listeners = new Set<() => void>();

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
  ask(rootPath: string, text: string, shown: string, keepKey: string | null = null): ConversationRequest {
    const request = { text, shown, nonce: nextRequestNonce(), keepKey };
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
  reset() {
    requests.clear();
    tell();
  },
};
