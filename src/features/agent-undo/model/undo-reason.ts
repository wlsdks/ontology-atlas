const KNOWN_REASONS = {
  'turn-open-elsewhere': 'reason.otherConversation',
  'other-conversation': 'reason.otherConversation',
  'too-slow': 'reason.tooSlow',
  'no-copy': 'reason.noCopy',
  'turn-running': 'reason.turnRunning',
  'vault-too-large': 'reason.tooLarge',
  'folder-unreadable': 'reason.folderUnreadable',
  'file-kept-changing': 'reason.keptChanging',
  'copy-damaged': 'reason.copyDamaged',
  'vault-root-not-granted': 'reason.notGranted',
  'write-failed': 'reason.fileNotWritten',
  'undo-store-newer': 'reason.newerStore',
  'unknown-group': 'reason.outdated',
} as const;

type UndoReasonKey = (typeof KNOWN_REASONS)[keyof typeof KNOWN_REASONS] | 'reason.storeUnavailable';

/** The reasons whose detail begins with the file they are about, and how they read with its name. */
const NAMED_REASONS = {
  'reason.fileNotWritten': 'reason.namedNotWritten',
  'reason.keptChanging': 'reason.namedKeptChanging',
} as const;

/** The message under `agentUndo` that says, in plain words, why there is no undo or why it stopped. */
export function undoReasonKey(code: string): UndoReasonKey {
  return KNOWN_REASONS[code as keyof typeof KNOWN_REASONS] ?? 'reason.storeUnavailable';
}

/** The store's code for an undo that stopped after some files were back; its reason follows the code. */
const STOPPED_PARTWAY = 'undo-partway';

export interface UndoFailure {
  reason: UndoReasonKey | (typeof NAMED_REASONS)[keyof typeof NAMED_REASONS];
  /** The file it stopped at, where the store named one. */
  path: string;
  /** Some files moved before it stopped, so the folder is not as it was before the press. */
  partway: boolean;
}

/** What to tell the person about an undo that failed with `code` and the store's `detail`. */
export function undoFailure(code: string | null, detail: string | null): UndoFailure {
  const partway = code === STOPPED_PARTWAY;
  const [inner = '', ...rest] = partway ? (detail ?? '').split(': ') : [code ?? 'store-unavailable', ...(detail ?? '').split(': ')];
  const reason = undoReasonKey(inner.trim());
  const path = reason in NAMED_REASONS ? (rest[0] ?? '').trim() : '';
  return { reason: path === '' ? reason : NAMED_REASONS[reason as keyof typeof NAMED_REASONS], path, partway };
}
