import type { useTranslations } from 'use-intl';
import type { RecentVaultCounts, RecentVaultRow } from '../lib/recent-vault-row';

/** What a folder holds, in its own things: a customer's documents, taught jobs and sources, or a map's documents and concepts. */
export function folderCountsLabel(counts: Omit<RecentVaultCounts, 'countedAt'> | null, t: ReturnType<typeof useTranslations>): string {
  if (!counts) return t('contentsUncounted');
  return counts.organization
    ? t(counts.organization.jobs > 0 ? 'taughtContents' : 'organizationContents', { ...counts.organization })
    : t('contents', { docs: counts.docCount, concepts: counts.conceptCount });
}

/** What a row holds: its projects, where several open together, or what its folder does. */
export const rowContentsLabel = ({ projects, counts }: Pick<RecentVaultRow, 'projects' | 'counts'>, t: ReturnType<typeof useTranslations>): string =>
  projects === null ? folderCountsLabel(counts, t) : t('projects', { count: projects });
