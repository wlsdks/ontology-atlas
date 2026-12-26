import type { ChatDraft } from '@/shared/lib/agent-chat/chat-drafts';

export type ChatDraftPresence = { key: string; seen: boolean; hadRequest: boolean; retired: boolean } | null;

/** What the box was opened about is over once it is empty, or once its request went and the person's words returned. */
export function reportChatDraftPresence(
  store: { read: () => ChatDraft },
  key: string,
  setPresence: (update: (current: ChatDraftPresence) => ChatDraftPresence) => void,
  present: boolean,
) {
  const { draft, request } = store.read().box;
  const hasDraft = present || draft.trim().length > 0;
  const hasRequest = request !== null;
  setPresence((current) => {
    if (current?.key !== key) return { key, seen: hasDraft, hadRequest: hasRequest, retired: false };
    const isOver = (!hasDraft && current.seen) || (!hasRequest && current.hadRequest);
    return { key, seen: current.seen || hasDraft, hadRequest: current.hadRequest || hasRequest, retired: current.retired || isOver };
  });
}
