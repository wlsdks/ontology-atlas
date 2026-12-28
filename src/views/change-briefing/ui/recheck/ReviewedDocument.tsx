import { useCallback, useMemo, useState, type ComponentProps } from 'react';
import { useNavigate } from '@tanstack/react-router';
import { useLocale, useTranslations } from 'use-intl';
import { OPENED_FROM_REVIEW, docsVaultAddress, type VaultDoc } from '@/entities/docs-vault';
import { useLocalVaultState } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { resolveLocaleDisplayName } from '@/shared/lib/locale-text/locale-display-name';
import { controlClass } from '@/shared/ui/control-class';
import { DocsVaultViewer, useNoteReading } from '@/widgets/docs-vault';
import type { RecheckRow } from '../../model/recheck';
import { relationReasons } from '../../model/relation-reasons';

const addressOf = (slug: string, hash?: string) => docsVaultAddress({ slug, hash, via: OPENED_FROM_REVIEW });
/** The reader's own column. Its gutter reaches back so the text starts under the pane's name. */
export const REVIEW_COLUMN = 'w-full min-w-0 max-w-[var(--measure-doc-column)]';

/** The row's document, while the open folder holds it. */
export function useReviewedDocument({ docSlug }: RecheckRow): VaultDoc | null {
  const { manifest } = useLocalVaultState('manifest');
  return useMemo(() => manifest?.docs.find(({ slug }) => slug === docSlug) ?? null, [manifest, docSlug]);
}

/** A document whole, as its own page reads it, then why it is related to others; a link in its text opens there, with the way back here, and a relation's name is read in place. */
export function ReviewedDocument({ doc, inset, onBodyPainted, onRead, className }: { doc: VaultDoc; onRead: (slug: string) => void; className?: string } & Pick<ComponentProps<typeof DocsVaultViewer>, 'inset' | 'onBodyPainted'>) {
  const navigate = useNavigate();
  const { manifest } = useLocalVaultState('manifest');
  const { getDocContent, resolveImage } = useNoteReading();
  const slugs = useMemo(() => new Set(manifest?.docs.map(({ slug }) => slug)), [manifest]);
  const [isPainted, setPainted] = useState(false);
  const painted = useCallback((...body: Parameters<NonNullable<typeof onBodyPainted>>) => {
    setPainted(true);
    onBodyPainted?.(...body);
  }, [onBodyPainted]);
  return <div className={cn(REVIEW_COLUMN, className)}>
    <DocsVaultViewer doc={doc} vaultSlugs={slugs} getDocContent={getDocContent} resolveImage={resolveImage} getDocAddress={addressOf} onNavigate={(slug) => void navigate(addressOf(slug))} onBodyPainted={painted} inset={inset} />
    {isPainted ? <Relations doc={doc} docs={manifest?.docs ?? []} onRead={onRead} /> : null}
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
