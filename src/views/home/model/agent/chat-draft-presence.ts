import type { ChatDraft } from '@/shared/lib/agent-chat/chat-drafts';

export type ChatDraftPresence = { key: string; seen: boolean; retired: boolean } | null;

export function reportChatDraftPresence(
  store: { read: () => ChatDraft },
  key: string,
  setPresence: (update: (current: ChatDraftPresence) => ChatDraftPresence) => void,
  present: boolean,
) {
  const hasDraft = present || store.read().text.trim().length > 0;
  setPresence((current) => {
    if (current?.key !== key) return { key, seen: hasDraft, retired: false };
    return { ...current, seen: current.seen || hasDraft, retired: current.retired || (!hasDraft && current.seen) };
  });
}
