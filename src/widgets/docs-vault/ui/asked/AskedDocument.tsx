import { useCallback, useMemo, useState, type ComponentProps } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';
import { docsVaultAddress, type VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { controlClass } from '@/shared/ui/control-class';
import { relationReasons } from '../../model/asked/relation-reasons';
import { useNoteReading } from '../../model/use-note-reading';
import { DocsVaultViewer } from '../DocsVaultViewer';

/** The reader's own column. Its gutter reaches back so the text starts under the sheet's name. */
export const ASKED_COLUMN = 'w-full min-w-0 max-w-[var(--measure-doc-column)]';

/** The document `slug`, while the open folder holds it. */
export function useAskedDocument(slug: string | null): VaultDoc | null {
  const { manifest } = useLocalVaultState('manifest');
  return useMemo(() => manifest?.docs.find((doc) => doc.slug === slug) ?? null, [manifest, slug]);
}

/**
 * A document whole, as its own page reads it, with a page's own block in it, then why it is related to
 * others; a link in its text opens there, with the way back `via` names, and a relation's name is read in place.
 */
export function AskedDocument({ doc, via, onBodyPainted, onRead = null, className, ...asked }: {
  doc: VaultDoc;
  /** The screen the document's page leads back to. */
  via: string;
  /** Reads a related document in place; without it the relations are not listed. */
  onRead?: ((slug: string) => void) | null;
  className?: string;
} & Pick<ComponentProps<typeof DocsVaultViewer>, 'inset' | 'onBodyPainted' | 'answers' | 'titleDrawnAbove'>) {
  const navigate = useNavigate();
  const { manifest } = useLocalVaultState('manifest');
  const { getDocContent, resolveImage } = useNoteReading();
  const slugs = useMemo(() => new Set(manifest?.docs.map(({ slug }) => slug)), [manifest]);
  const addressOf = useCallback((slug: string, hash?: string) => docsVaultAddress({ slug, hash, via }), [via]);
  const [isPainted, setPainted] = useState(false);
  const painted = useCallback((...body: Parameters<NonNullable<typeof onBodyPainted>>) => {
    setPainted(true);
    onBodyPainted?.(...body);
  }, [onBodyPainted]);
  return <div className={cn(ASKED_COLUMN, '[&_li:has(>figure:only-child)]:-ml-6 [&_li:has(>figure:only-child)]:list-none [&_[data-asked-line]]:text-[color:var(--color-text-tertiary)] [&_[data-asked-note]]:-mt-2 [&_[data-asked-note]]:text-body [&_[data-asked-note]]:leading-body [&_[data-asked-note]]:text-[color:var(--color-text-tertiary)]', className)}>
    <DocsVaultViewer doc={doc} vaultSlugs={slugs} getDocContent={getDocContent} resolveImage={resolveImage} getDocAddress={addressOf} onNavigate={(slug) => void navigate(addressOf(slug))} onBodyPainted={painted} {...asked} />
    {isPainted && onRead ? <Relations doc={doc} docs={manifest?.docs ?? []} onRead={onRead} /> : null}
  </div>;
}

function Relations({ doc, docs, onRead }: { doc: VaultDoc; docs: readonly VaultDoc[]; onRead: (slug: string) => void }) {
  const reach = useTranslations('conceptReach');
  const words = useTranslations('edgeTypes');
  const locale = useLocale();
  const reasons = useMemo(() => relationReasons(doc), [doc]);
  if (reasons.length === 0) return null;
  return <dl data-testid="review-relations" className="-mt-3 space-y-4.5 px-[var(--measure-doc-gutter)] pb-10">
    {reasons.map(({ slug, word, reason }) => {
      const other = docs.find((each) => each.slug === slug);
      const name = other ? resolveLocaleDisplayName(other.frontmatter, locale, other.title) : slug;
      return <div key={slug}>
        <dt className="flex items-baseline gap-2">
          {other ? <button type="button" onClick={() => onRead(slug)} className={controlClass({ shape: 'link', tone: 'strong', className: 'text-body-lg font-[var(--font-weight-emphasis)]' })}>{name}</button>
            : <span className="text-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</span>}
          <span className="text-body text-[color:var(--color-text-tertiary)]">{word === 'depends_on' ? reach('needs') : words(word)}</span>
        </dt>
        <dd className="mt-1 max-w-[var(--measure-prose)] text-body-lg text-[color:var(--color-text-tertiary)]">{reason}</dd>
      </div>;
    })}
  </dl>;
}
