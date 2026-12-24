import { getTauriInvoke } from './tauri-vault-runtime';

/** Whether the collection file held `expectedContent` still and was replaced; `null` outside the app. */
export async function writeTauriLibraryCollections(
  rootPath: string,
  expectedContent: string | null,
  content: string,
): Promise<boolean | null> {
  const invoke = getTauriInvoke();
  if (!invoke) return null;
  return invoke<boolean>('write_library_collections', { rootPath, expectedContent, content });
}
