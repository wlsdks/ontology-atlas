import { useEffect, useMemo } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { useAskedMap, useLocalVaultState } from '@/entities/vault-session';
import { useCodeRepository, type CodeRepository } from '@/features/harness-report';
import type { AskedMap } from '@/shared/contract/wiki';
import { useArrivalMemory } from '@/shared/lib/navigation/route-arrival-memory';

import { conceptParts, folderParts, type WikiPart } from './parts';
import { useWikiRecent, type WikiRecent } from './use-wiki';

const NO_DOCS: never[] = [];
const NO_FOLDERS: string[] = [];

export interface WikiPartsRead {
  repository: CodeRepository;
  map: AskedMap | null;
  parts: readonly WikiPart[];
  /** `undefined` before the first answer. */
  recent: WikiRecent | undefined;
  /** No answer came and the last ask failed. */
  hasFailed: boolean;
  /** Git was read, and it has neither a reason nor a part to tell. */
  isBare: boolean;
}

/** The parts of the open folder's code and the reasons that came last; nothing is asked while `isAsked` is false. */
export function useWikiParts(isAsked: boolean): WikiPartsRead {
  const t = useTranslations('wikiParts.list');
  const locale = useLocale();
  const { manifest } = useLocalVaultState('manifest');
  const docs = manifest?.docs ?? NO_DOCS;
  const map = useAskedMap();
  const repository = useCodeRepository();
  const root = isAsked ? repository.root : null;
  const concepts = useMemo(() => conceptParts(docs, locale, t('noGroup')), [docs, locale, t]);
  const slugs = useMemo(() => concepts.map(({ key }) => key), [concepts]);
  const { value, hasFailed } = useWikiRecent(root, map, slugs, repository.attempt);
  // Kept for the way back to this screen, which would else start from nothing each time.
  const [before, keep] = useArrivalMemory<WikiRecent | undefined>(root && `wiki:recent:${root}`, undefined);
  useEffect(() => {
    if (value && value !== before) keep(value);
  }, [value, before, keep]);
  const recent = value ?? before;
  const folders = recent?.kind === 'read' ? recent.folders : NO_FOLDERS;
  const topFolder = t('topFolder');
  const otherFolders = t('otherFolders');
  const parts = useMemo(() => (concepts.length > 0 ? concepts : folderParts(folders, locale, { topFolder, otherFolders })), [concepts, folders, locale, topFolder, otherFolders]);
  return {
    repository,
    map,
    parts,
    recent,
    hasFailed: hasFailed && recent === undefined,
    isBare: recent?.kind === 'read' && recent.recent.length === 0 && parts.length === 0,
  };
}
