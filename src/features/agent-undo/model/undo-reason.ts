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

/** The message under `agentUndo` that says, in plain words, why there is no undo or why it stopped. */
export function undoReasonKey(code: string): UndoReasonKey {
  return KNOWN_REASONS[code as keyof typeof KNOWN_REASONS] ?? 'reason.storeUnavailable';
}

/** The store's code for an undo that stopped after some files were back; its reason follows the code. */
const STOPPED_PARTWAY = 'undo-partway';

export interface UndoFailure {
  reason: UndoReasonKey;
  /** Some files moved before it stopped, so the folder is not as it was before the press. */
  partway: boolean;
}

/** What to tell the person about an undo that failed with `code` and the store's `detail`. */
export function undoFailure(code: string | null, detail: string | null): UndoFailure {
  if (code !== STOPPED_PARTWAY) return { reason: undoReasonKey(code ?? 'store-unavailable'), partway: false };
  const inner = (detail ?? '').trim().split(':')[0]!.trim();
  return { reason: undoReasonKey(inner), partway: true };
}
