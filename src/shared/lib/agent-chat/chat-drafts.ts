import { holdWords } from '@/shared/lib/navigation/kept-words';
import { EMPTY_BOX, outlivesScreen, type MessageBox } from './message-box';

export interface ChatDraft {
  box: MessageBox;
  /** The prepared request the box took last, which it never takes a second time. */
  prefillNonce: number | null;
}

export const EMPTY_CHAT_DRAFT: ChatDraft = { box: EMPTY_BOX, prefillNonce: null };

/** What stands unsent by dock and folder path: a folder opened again is another handle, and the same place to them. */
const drafts = new Map<string, MessageBox>();
const wordsOf = (dock: string) => `chat-draft:${dock}`;

function keep(dock: string, box: MessageBox) {
  const holds = box.draft.trim() !== '';
  if (holds) drafts.set(dock, box);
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
    this.current = { ...EMPTY_CHAT_DRAFT, box: (dock === null ? undefined : drafts.get(dock)) ?? EMPTY_BOX };
  }

  read(): ChatDraft {
    return this.current;
  }

  write(draft: ChatDraft) {
    this.current = draft;
    // Any other prepared request needs its originating review and source guards, so it ends with this store.
    if (this.dock !== null) keep(this.dock, outlivesScreen(draft.box));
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
  keep(dock, EMPTY_BOX);
}
