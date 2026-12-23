/** How the text on screen stands against its file. */
export type SaveState = 'saved' | 'unsaved' | 'saving' | 'failed';

/** A write under way outranks the words not saved; a save that failed is told until the next one. */
export function saveStateOf(input: { saving: boolean; dirty: boolean; failed: boolean }): SaveState {
  if (input.saving) return 'saving';
  if (!input.dirty) return 'saved';
  return input.failed ? 'failed' : 'unsaved';
}
