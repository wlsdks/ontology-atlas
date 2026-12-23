import { useMemo } from 'react';
import { useTranslations } from 'use-intl';

import { docsVaultAddress } from '@/entities/docs-vault';
import { cn } from '@/shared/lib/cn';
import { unreadFiles } from '@/shared/lib/organization/unread-files';
import { useFolderRead } from '@/shared/lib/organization/use-folder-read';
import { nativeOrganizationOverview, type OrganizationOverview, type OrganizationProblem } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

/** Files named before the rest are counted. */
const NAMED = 3;

/**
 * Said wherever a screen draws a conclusion from the folder: which files could not be read, so what
 * they say is missing from it, each opening as a document. Nothing when every file was read.
 */
export function UnreadFilesNote({ problems, className }: { problems: readonly OrganizationProblem[]; className?: string }) {
  const t = useTranslations('organization.unread');
  const files = useMemo(() => unreadFiles(problems), [problems]);
  if (files.length === 0) return null;
  return (
    // A span: stages take their note inside a paragraph.
    <span role="status" data-testid="organization-unread-files" className={cn('flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5 text-label leading-label text-[color:var(--color-text-secondary)]', className)}>
      <span>{t('line', { count: files.length })}</span>
      {files.slice(0, NAMED).map((slug) => (
        <Link key={slug} {...docsVaultAddress({ slug })} data-testid="organization-unread-file" title={`${slug}.md`} className={cn(controlClass({ shape: 'link', size: 'sm', tone: 'accent' }), 'min-w-0 truncate')}>
          {`${slug.slice(slug.lastIndexOf('/') + 1)}.md`}
        </Link>
      ))}
      {files.length > NAMED ? <span className="tabular-nums">{t('more', { count: files.length - NAMED })}</span> : null}
    </span>
  );
}

const NOTHING: OrganizationOverview = {
  documents: [], accountsDiffer: [], paperOutOfDate: [], secondhand: [], notKnown: [], pastDue: [], sourcesUnread: [], problems: [], documentsRead: 0, documentsUnreadable: 0,
};

/** The same note for a screen whose own answer names no problem: it asks the folder's overview for them. */
export function FolderUnreadFilesNote({ rootPath, folderStamp, className }: { rootPath: string | null; folderStamp: unknown; className?: string }) {
  const { value } = useFolderRead(rootPath, folderStamp, nativeOrganizationOverview, NOTHING);
  return value ? <UnreadFilesNote problems={value.problems} className={className} /> : null;
}
