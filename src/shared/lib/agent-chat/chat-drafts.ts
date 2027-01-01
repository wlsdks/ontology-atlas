import { holdWords } from '@/shared/lib/navigation/kept-words';
import { keepUnsentWords, unsentWords } from '@/shared/lib/agent-chat/unsent-words';

import { EMPTY_BOX, outlivesScreen, ownWords, type MessageBox } from './message-box';

export interface ChatDraft {
  box: MessageBox;
  /** The prepared request the box took last, which it never takes a second time. */
  prefillNonce: number | null;
}

export const EMPTY_CHAT_DRAFT: ChatDraft = { box: EMPTY_BOX, prefillNonce: null };

/** What stands unsent by dock and folder path: a folder opened again is another handle, and the same place to them. */
const drafts = new Map<string, MessageBox>();
const wordsOf = (dock: string) => `chat-draft:${dock}`;
/** The folder's own conversation stands at the same place in the next run; any other dock ends with this one. */
const FOLDERS_OWN = 'map:';
const standsAgain = (dock: string) => dock.startsWith(FOLDERS_OWN);
/** The dock of the conversation of the whole `folder`. */
export const folderDock = (folder: string) => `${FOLDERS_OWN}${folder}`;

function keep(dock: string, box: MessageBox) {
  if (box.draft.trim() !== '') drafts.set(dock, box);
  else drafts.delete(dock);
  if (!standsAgain(dock)) return holdWords(wordsOf(dock), box.draft.trim() !== '');
  keepUnsentWords(wordsOf(dock), ownWords(box));
  // What the app wrote into the box ends with it, where the person's own words are kept.
  holdWords(`${wordsOf(dock)}:request`, box.request !== null);
}

function left(dock: string): MessageBox {
  const here = drafts.get(dock);
  if (here) return here;
  const draft = standsAgain(dock) ? unsentWords(wordsOf(dock)) : '';
  return draft === '' ? EMPTY_BOX : { ...EMPTY_BOX, draft };
}

// Prototype methods keep the production minifier from lifting draft closures
// into the dock's render scope, which would retain the previous vault snapshot.
class ChatDraftStore {
  private current: ChatDraft;

  private readonly dock: string | null;

  readonly tellsQuit: boolean;

  constructor(dock: string | null) {
    this.dock = dock;
    this.tellsQuit = dock !== null;
    this.current = { ...EMPTY_CHAT_DRAFT, box: dock === null ? EMPTY_BOX : left(dock) };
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
 * The unsent words of one dock, and of the folder's own conversation through the end of the app too: `dock` names the conversation's place and
 * its folder (`map:/work/shop`). With null they end with the panel.
 */
export function createChatDraftStore(dock: string | null) {
  return new ChatDraftStore(dock);
}

/** A first map of a project opens in a folder of its own: what was written to the project goes along, unless words stand there. What it returns takes that back. */
export function moveFolderDraft(from: string, to: string): () => void {
  const box = left(folderDock(from));
  if (box.draft.trim() === '' || left(folderDock(to)).draft.trim() !== '') return () => undefined;
  const move = (between: string, and: string) => {
    keep(folderDock(between), EMPTY_BOX);
    keep(folderDock(and), box);
  };
  move(from, to);
  return () => move(to, from);
}

/** The conversation is gone for good, so nothing can show its words again. */
export function forgetChatDraft(dock: string): void {
  keep(dock, EMPTY_BOX);
}
