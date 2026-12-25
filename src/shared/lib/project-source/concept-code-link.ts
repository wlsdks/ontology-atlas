/** What a screen draws for the one code file a concept's own document names, and the presses on it. */
export interface ConceptCodeLink {
  /** The `path:` of the document; `null` when it has none, and for a list written by hand. */
  own: string | null;
  /** Whether a file can be linked: the document names none, or the one it names is gone. */
  isWanted: boolean;
  /**
   * `reading` until the folder is known. `ready` compares the file with the document from then on;
   * `uncompared` has no Git to do that with.
   */
  folder: 'reading' | 'unconnected' | 'unread' | 'ready' | 'uncompared';
  /** Why the last press changed nothing, as a sentence. */
  refusal: string | null;
  isBusy: boolean;
  onPick: () => void;
  /** Absent where the folder must be connected first and no project says to which one. */
  onConnect?: () => void;
  onUnlink?: () => void;
}
