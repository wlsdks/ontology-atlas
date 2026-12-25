import { FileX } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { StrandedDocument } from '@/entities/docs-vault';
import { cn } from '@/shared/lib/cn';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { controlClass } from '@/shared/ui/control-class';
import { pageRowClass } from '@/shared/ui/page-ground';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * The way back to words whose document left the folder, above the list that no longer has it: one row
 * for each, and nothing while there are none.
 */
export function StrandedDocumentRows({ documents, selectedSlug, addressOf, className }: {
  documents: readonly StrandedDocument[];
  selectedSlug: string | null;
  addressOf: (slug: string) => AppAddress;
  className?: string;
}) {
  const t = useTranslations('leaveQuestion');
  if (documents.length === 0) return null;
  return (
    <ul data-testid="docs-stranded" className={cn('flex-none border-b border-[color:var(--color-overlay-2)] py-1 pl-0.5', className)}>
      {documents.map(({ slug, title }) => {
        const isOpen = slug === selectedSlug;
        const says = t('waiting', { name: title });
        return (
          <li key={slug}>
            <Link
              {...addressOf(slug)}
              title={says}
              aria-current={isOpen ? 'page' : undefined}
              data-testid="docs-stranded-row"
              className={controlClass({ shape: 'row', size: 'md', tone: isOpen ? 'strong' : 'secondary', active: isOpen, hoverSurface: 'lift', className: cn('gap-1.5 rounded-chip text-body', pageRowClass(isOpen, 'pr-5')) })}
            >
              <FileX size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-status-warning)]" />
              <span className="min-w-0 truncate">{says}</span>
            </Link>
          </li>
        );
      })}
    </ul>
  );
}
