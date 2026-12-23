import { readStrictUtf8Text } from '@/shared/lib/vault-folder/strict-utf8-text';

/** What the editor reads a file with: it saves the whole file, so it starts only from text that is the file's bytes. */
export function readWholeNotes(handles: Pick<Map<string, { getFile(): Promise<File> }>, 'get'>) {
  return async (slug: string): Promise<string> => {
    const file = handles.get(slug);
    if (!file) throw new Error(`Local vault: no file handle for "${slug}"`);
    return readStrictUtf8Text(await file.getFile(), `${slug}.md`);
  };
}
