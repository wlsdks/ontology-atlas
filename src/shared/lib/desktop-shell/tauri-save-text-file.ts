import { nativeInvoke } from './native-invoke';

export interface TextFile {
  /** The name the save panel offers; the person may change it. */
  fileName: string;
  text: string;
}

/**
 * Asks in the system's save panel where `file` goes and writes it there. Resolves with the name it was
 * saved under, or `null` when the person cancelled; rejects when it was not written. The app's window
 * saves no file a link points at, so every export goes through here.
 */
export async function saveTextFile(dialogTitle: string, { fileName, text }: TextFile): Promise<string | null> {
  const invoke = nativeInvoke();
  if (!invoke) throw new Error('save-file-unavailable');
  return invoke<string | null>('save_text_file', { dialogTitle, fileName, text });
}
