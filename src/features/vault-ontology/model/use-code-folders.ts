import type { ConceptCodeFolder } from '@/shared/lib/open-vault/evidence-protocol';
import { codeFoldersOfOpenVault, type CodeFoldersReply } from '@/shared/lib/open-vault/tauri-open-vault-evidence';
import { useGitAnswer, type GitQuestion } from './git-answers';

/** Asked once for the whole map, so a card draws its button at once and moves nothing under it. */
const CODE_FOLDERS: GitQuestion<CodeFoldersReply> = {
  key: 'code folders',
  ask: async (at, look) => ({ value: await codeFoldersOfOpenVault(at, look) }),
  isSame: (a, b) => JSON.stringify(a) === JSON.stringify(b),
};

/** Where the code of every concept of the open folder is looked for; `null` until it is known. */
export function useCodeFolders(isWanted: boolean): CodeFoldersReply | null {
  return useGitAnswer(isWanted ? CODE_FOLDERS : null).value;
}

export const codeFolderOf = (folders: CodeFoldersReply, slug: string): ConceptCodeFolder =>
  folders.apart.find(({ slugs }) => slugs.includes(slug))?.folder ?? folders.usual;

/** Whether a connected folder cannot be read, which choosing it again answers. */
export const hasUnreadCodeFolder = (folders: CodeFoldersReply): boolean =>
  [folders.usual, ...folders.apart.map(({ folder }) => folder)].some(({ state }) => state === 'unread');
