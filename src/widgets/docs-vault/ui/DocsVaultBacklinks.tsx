import { useState } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { FileText } from 'lucide-react';

import type { VaultDoc } from '@/entities/docs-vault';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { Chip } from '@/shared/ui';
import { OntologyMapKindGlyph, isOntologyMapRenderableKind } from '@/shared/ui/ontology-node/map-kind-glyph';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** As many as one line of the reading column holds; the rest come on asking. */
const SHOWN_FIRST = 3;

const CHIP = 'min-h-7 max-w-full rounded-chip border-transparent bg-[color:var(--color-overlay-2)] px-2.5 py-0.5 text-body hover:bg-[color:var(--color-overlay-3)]';

/** The documents that name this one, each a way there. */
export function DocsVaultBacklinks({ sources, onNavigate }: {
  sources: readonly VaultDoc[];
  onNavigate: (slug: string) => void;
}) {
  const t = useTranslations('vaultWidgets.backlinks');
  const locale = useLocale();
  const [open, setOpen] = useState(false);
  const shown = open ? sources : sources.slice(0, SHOWN_FIRST);
  return (
    <div data-testid="docs-backlinks" className="flex min-w-0 flex-wrap items-center gap-2">
      {shown.map((doc) => {
        const kind = typeof doc.frontmatter?.kind === 'string' ? doc.frontmatter.kind : '';
        return (
          <Chip key={doc.slug} tone="secondary" hoverInk="strong" onClick={() => onNavigate(doc.slug)} className={CHIP}>
            {isOntologyMapRenderableKind(kind) ? (
              <OntologyMapKindGlyph kind={kind} size={12} className="flex-none" />
            ) : (
              <FileText size={ICON_SIZE.sm} className="flex-none opacity-60" aria-hidden />
            )}
            <span className="truncate">{resolveLocaleDisplayName(doc.frontmatter, locale, doc.title)}</span>
          </Chip>
        );
      })}
      {sources.length > shown.length ? (
        <Chip tone="muted" hoverInk="strong" data-testid="docs-backlinks-more" onClick={() => setOpen(true)} className={CHIP}>
          {t('more', { count: sources.length - shown.length })}
        </Chip>
      ) : null}
    </div>
  );
}
