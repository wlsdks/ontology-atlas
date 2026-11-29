const KNOWN_REASONS = {
  'turn-open-elsewhere': 'reason.otherConversation',
  'turn-running': 'reason.turnRunning',
  'vault-too-large': 'reason.tooLarge',
  'file-kept-changing': 'reason.keptChanging',
  'copy-damaged': 'reason.copyDamaged',
  'vault-root-not-granted': 'reason.notGranted',
} as const;

type UndoReasonKey = (typeof KNOWN_REASONS)[keyof typeof KNOWN_REASONS] | 'reason.storeUnavailable';

/** The message under `agentUndo` that says, in plain words, why there is no undo or why it stopped. */
export function undoReasonKey(code: string): UndoReasonKey {
  return KNOWN_REASONS[code as keyof typeof KNOWN_REASONS] ?? 'reason.storeUnavailable';
}
