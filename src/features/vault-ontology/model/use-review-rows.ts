import { useCallback, useMemo } from 'react';

import { useOpenFolderManifest } from '@/entities/vault-session';
import type { OpenVaultIdentity } from '@/shared/lib/open-vault/open-vault-protocol';
import { askValidation } from '@/shared/lib/open-vault/tauri-open-vault-validation';
import type { ReviewQueueRow, ReviewStanding } from '@/shared/lib/open-vault/validation-protocol';
import { useFolderAnswer, useFolderAnswerState } from './use-folder-answer';

const NONE = { rows: [], current: [] };

const askReviews = (at: OpenVaultIdentity) => askValidation(at, { type: 'reviews' });

export interface ReviewRows {
  rows: readonly ReviewQueueRow[];
  /** The slugs of the documents whose approval still describes what they say. */
  current: readonly string[];
  /** True until the first answer about this folder; a later read keeps the previous rows. */
  reading: boolean;
}

/**
 * The documents that wait for a person, one answer for every screen that names them: raised ones, and
 * approved ones that say something else since or could not be read. A mark says that no Atlas tool
 * wrote it, not who did. A folder where no document carries one is not asked about.
 */
export function useReviewRows(): ReviewRows {
  const { docs } = useOpenFolderManifest();
  const isMarked = useMemo(() => docs.some((doc) => doc.frontmatter?.review_state !== undefined), [docs]);
  const { value, waiting } = useFolderAnswerState(isMarked ? 'reviews' : null, askReviews);
  return useMemo(() => {
    const { rows, current } = value ?? NONE;
    return { rows, current, reading: waiting };
  }, [value, waiting]);
}

/** How the approval of `slug` stands against the document as it reads now; `null` until Rust answers. */
export function useReviewStanding(slug: string | null): ReviewStanding | null {
  const ask = useCallback(
    async (at: OpenVaultIdentity) => (await askValidation(at, { type: 'review', slug: slug! })).standing,
    [slug],
  );
  return useFolderAnswer(slug === null ? null : `review ${slug}`, ask);
}
