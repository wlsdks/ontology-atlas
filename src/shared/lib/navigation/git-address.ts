import { DESTINATION_ADDRESS } from '@/shared/config/destinations';

declare module '@tanstack/react-router' {
  interface HistoryState {
    /** The person comes to give the repository a name for its commits, so its form opens with the screen. */
    asksCommitName?: true;
  }
}

/** Git's screen with the form for the name and email of this repository's commits. */
export const GIT_NAME_ADDRESS = { ...DESTINATION_ADDRESS.git, state: { asksCommitName: true } } as const;

/** Git's screen with the open folder's document `slug` chosen among the changed files. */
export function gitDocumentAddress(slug: string) {
  return { ...DESTINATION_ADDRESS.git, search: { document: slug } } as const;
}
