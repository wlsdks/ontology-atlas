import { useTranslations } from 'use-intl';

import type { NoteVaultScan } from '@/shared/lib/vault-folder/native-vault/note-vault-protocol';
import { cn } from '@/shared/lib/cn';

import { namesShown, noteVaultLeftOut } from '../model/note-vault-flow';

/**
 * What the press will not bring though the vault holds it, before the press: why, how many and
 * which. Without it a folder of notes left out for its name is missed only once it is needed.
 */
export function NoteVaultLeftOut({
  id,
  scan,
  edited,
  className,
}: {
  id: string;
  scan: NoteVaultScan;
  /** Copies of the ticked folders that somebody edited here. */
  edited: readonly string[];
  className?: string;
}) {
  const t = useTranslations('libraryImport.noteVault');
  const tReason = useTranslations('library.drop.skippedReasons');
  const rows = [
    ...(edited.length > 0 ? [{ key: 'edited', label: t('edited'), count: edited.length, names: edited }] : []),
    ...noteVaultLeftOut(scan).map(({ reason, count, names }) => ({ key: reason, label: tReason(reason), count, names })),
  ];
  if (rows.length === 0) return null;
  return (
    <section data-testid={`${id}-left-out`} aria-labelledby={`${id}-left-out-heading`} className={cn('flex flex-col', className)}>
      <h3 id={`${id}-left-out-heading`} className="text-label font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
        {t('leftOut')}
      </h3>
      <ul className="mt-1 flex flex-col divide-y divide-[color:var(--color-divider)]">
        {rows.map((row) => (
          <li key={row.key} data-testid={`${id}-left-out-row`} data-reason={row.key} className="flex flex-col gap-0.5 py-1.5 text-label leading-prose">
            <span className="flex items-baseline justify-between gap-3 text-[color:var(--color-text-secondary)]">
              <span className="min-w-0 break-keep">{row.label}</span>
              <span className="shrink-0 tabular-nums">{t('folderCount', { count: row.count })}</span>
            </span>
            <span className="text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{namesShown(row.names, row.count)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
