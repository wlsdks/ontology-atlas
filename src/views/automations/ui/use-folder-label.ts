import { useTranslations } from 'use-intl';

const WIKI_WORDS = { wiki: 'placeWiki', 'wiki/answers': 'placeAnswers', sources: 'placeSources' } as const;
const wikiWordOf = (path: string) => (Object.hasOwn(WIKI_WORDS, path) ? WIKI_WORDS[path as keyof typeof WIKI_WORDS] : null);

export interface FolderLabel {
  name: string;
  /** The path, when the name alone does not say which folder it is. */
  path: string | null;
}

/** A folder by the word the Wiki uses for it; any other by its own name, with its path when it is inside another. */
export function useFolderLabel(): (path: string) => FolderLabel {
  const t = useTranslations('library.rounds.sheet');
  return (path) => {
    const word = wikiWordOf(path);
    if (word) return { name: t(word), path: null };
    const name = path.slice(path.lastIndexOf('/') + 1);
    return { name, path: name === path ? null : path };
  };
}

/** Saved answers are reviewed on their own, so a run judges and writes none of them. */
export const holdsSavedAnswers = (path: string) => path === 'wiki/answers' || path.startsWith('wiki/answers/');

const holdsNothingToRead = (path: string) => holdsSavedAnswers(path) || !['wiki', 'sources'].includes(path.split('/', 1)[0]!);

/**
 * The folders a run can be limited to: the Wiki's pages and sources, which are all a run reads. One it
 * finds nothing in, such as saved answers or a folder of concepts, stands only while it is chosen.
 */
export function foldersToChoose(folders: readonly string[], chosen: readonly string[]): string[] {
  const offered = [...new Set([...folders, ...chosen.filter(holdsNothingToRead)])]
    .filter((path) => !holdsNothingToRead(path) || chosen.includes(path));
  const known = Object.keys(WIKI_WORDS).filter((path) => offered.includes(path));
  return [...known, ...offered.filter((path) => wikiWordOf(path) === null)];
}
