import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { FileText } from 'lucide-react';
import { docsVaultAddress } from '@/entities/docs-vault';
import { topologyFocusAddress } from '@/entities/project';
import { cn } from '@/shared/lib/cn';
import { textPressClass } from '@/shared/ui/controls/text-press';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** The name of the document on the sheet, its file, and the ways to its own page and its place on the map. */
export function AskedHead({ name, docSlug, nodeId, via, lead, className }: {
  name: string;
  docSlug: string | null;
  nodeId: string | null;
  /** The screen the document's page leads back to. */
  via: string;
  /** Stands where the document's mark does. */
  lead?: ReactNode;
  /** Another gutter, for a page whose text starts elsewhere. */
  className?: string;
}) {
  const reach = useTranslations('askedDocument');
  return <header data-testid="asked-head" className={cn('flex h-13 flex-none items-center gap-3 border-b border-[color:var(--color-divider)] pr-8 pl-14 @max-[44rem]/pane:px-6', className)}>
    {lead ?? <FileText size={ICON_SIZE.lg} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />}
    <h2 title={name} className="min-w-0 truncate text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{name}</h2>
    {docSlug !== null ? <span title={`${docSlug}.md`} className="min-w-0 flex-1 truncate font-mono text-label text-[color:var(--color-text-tertiary)]">{docSlug}.md</span> : <span className="flex-1" />}
    <span className="flex flex-none items-center gap-5">
      {docSlug !== null ? <Link {...docsVaultAddress({ slug: docSlug, via })} aria-label={reach('openDocumentLabel', { concept: name })} className={textPressClass()}>{reach('openDocument')}</Link> : null}
      {nodeId !== null ? <Link {...topologyFocusAddress(nodeId)} data-testid="asked-map" aria-label={reach('showOnMapLabel', { concept: name })} className={textPressClass()}>{reach('showOnMap')}</Link> : null}
    </span>
  </header>;
}
