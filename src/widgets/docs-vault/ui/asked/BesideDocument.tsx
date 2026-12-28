import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';
import { docsVaultAddress } from '@/entities/docs-vault';
import type { BesideNote } from '@/shared/lib/open-vault/validation-protocol';
import { cn } from '@/shared/lib/cn';
import { controlClass } from '@/shared/ui/control-class';
import { OntologyMapKindGlyph } from '@/shared/ui/ontology-node/map-kind-glyph';
import { Link } from '@/shared/ui/routing/link';

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';

/** What a person reads beside an asking document: the concepts of its question, the documents tied to it, and its code. */
export function BesideDocument({ notes, path, via, isAnswered = false, className }: { notes: readonly BesideNote[]; path: string | null; via: string; /** The words they were found in are an answer, not a question. */ isAnswered?: boolean; className?: string }) {
  const t = useTranslations('askedDocument');
  const named = notes.filter((note) => note.tie === 'named');
  const linked = notes.filter((note) => note.tie !== 'named');
  return <aside data-testid="asked-beside" aria-label={t('beside')} className={cn('min-w-0 space-y-8 [word-break:keep-all]', className)}>
    {named.length > 0 ? <Group title={t(isAnswered ? 'namedInAnswer' : 'named')}>{named.map((note) => <Note key={note.slug} note={note} detail={note.domain} via={via} />)}</Group> : null}
    {linked.length > 0 ? <Group title={t('linked')}>{linked.map((note) => <Note key={note.slug} note={note} detail={t(`tie.${note.tie as Exclude<BesideNote['tie'], 'named'>}`)} via={via} />)}</Group> : null}
    {path ? <Group title={t('code')}><p data-testid="asked-code" className={cn('font-mono text-code [overflow-wrap:anywhere]', TERTIARY)}>{path}</p></Group> : null}
  </aside>;
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return <section>
    <h3 className="mb-3.5 text-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{title}</h3>
    <div className="space-y-6">{children}</div>
  </section>;
}

function Note({ note: { slug, name, kind, text, tie }, detail, via }: { note: BesideNote; detail: string | null; via: string }) {
  return <div data-testid="asked-beside-note" data-tie={tie}>
    <p className="flex min-w-0 items-center gap-2">
      <OntologyMapKindGlyph kind={kind} size={14} className={cn('flex-none', TERTIARY)} />
      <Link {...docsVaultAddress({ slug, via })} className={controlClass({ shape: 'link', tone: 'strong', className: 'min-w-0 truncate text-body-lg font-[var(--font-weight-strong)]' })}>{name}</Link>
      {detail ? <span className={cn('flex-none text-body', TERTIARY)}>{detail}</span> : null}
    </p>
    {text ? <p className={cn('mt-1.5 line-clamp-4 text-body-lg [overflow-wrap:anywhere]', TERTIARY)}>{text}</p> : null}
  </div>;
}
