import { DESTINATION_ADDRESS } from '@/shared/config/destinations';

/** Git's screen with the open folder's document `slug` chosen among the changed files. */
export function gitDocumentAddress(slug: string) {
  return { ...DESTINATION_ADDRESS.git, search: { document: slug } } as const;
}
