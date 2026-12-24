import { holdWords } from '@/shared/lib/navigation/kept-words';

export interface ChatDraft {
  text: string;
  prefillNonce: number | null;
}

/** By dock and folder path: a folder opened again is another handle, and the same place to the person. */
const drafts = new Map<string, ChatDraft>();
const wordsOf = (dock: string) => `chat-draft:${dock}`;

// Prototype methods keep the production minifier from lifting draft closures
// into the dock's render scope, which would retain the previous vault snapshot.
class ChatDraftStore {
  private current: ChatDraft;

  private readonly dock: string | null;

  constructor(dock: string | null) {
    this.dock = dock;
    this.current = (dock === null ? undefined : drafts.get(dock)) ?? { text: '', prefillNonce: null };
  }

  read() {
    return { ...this.current };
  }

  write(draft: ChatDraft) {
    this.current = { ...draft };
    if (this.dock === null) return;
    // Prepared requests need their originating review and source guards.
    const kept = draft.prefillNonce === null && draft.text !== '';
    if (kept) drafts.set(this.dock, this.current);
    else drafts.delete(this.dock);
    holdWords(wordsOf(this.dock), kept && draft.text.trim() !== '');
  }
}

/**
 * The unsent words of one dock, for as long as the app runs: `dock` names the conversation's place and
 * its folder (`map:/work/shop`). With null they end with the panel.
 */
export function createChatDraftStore(dock: string | null) {
  return new ChatDraftStore(dock);
}

/** The conversation is gone for good, so nothing can show its words again. */
export function forgetChatDraft(dock: string): void {
  drafts.delete(dock);
  holdWords(wordsOf(dock), false);
}
