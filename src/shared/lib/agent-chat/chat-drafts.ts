import { holdWords } from '@/shared/lib/navigation/kept-words';
import { EMPTY_BOX, ownWords, type MessageBox } from './message-box';

export interface ChatDraft {
  box: MessageBox;
  /** The prepared request the box took last, which it never takes a second time. */
  prefillNonce: number | null;
}

export const EMPTY_CHAT_DRAFT: ChatDraft = { box: EMPTY_BOX, prefillNonce: null };

/** The person's own words by dock and folder path: a folder opened again is another handle, and the same place to them. */
const drafts = new Map<string, string>();
const wordsOf = (dock: string) => `chat-draft:${dock}`;

function keep(dock: string, words: string) {
  const holds = words.trim() !== '';
  if (holds) drafts.set(dock, words);
  else drafts.delete(dock);
  holdWords(wordsOf(dock), holds);
}

// Prototype methods keep the production minifier from lifting draft closures
// into the dock's render scope, which would retain the previous vault snapshot.
class ChatDraftStore {
  private current: ChatDraft;

  private readonly dock: string | null;

  constructor(dock: string | null) {
    this.dock = dock;
    const words = (dock === null ? undefined : drafts.get(dock)) ?? '';
    this.current = { ...EMPTY_CHAT_DRAFT, box: { ...EMPTY_BOX, draft: words } };
  }

  read(): ChatDraft {
    return this.current;
  }

  write(draft: ChatDraft) {
    this.current = draft;
    // A prepared request needs its originating review and source guards, so it ends with this store.
    if (this.dock !== null) keep(this.dock, ownWords(draft.box));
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
  keep(dock, '');
}
