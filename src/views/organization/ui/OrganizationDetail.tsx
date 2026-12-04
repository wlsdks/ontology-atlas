import { useLayoutEffect, useRef } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { gitHostPlatformFrom } from '@/shared/lib/git/git-install-guide';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import type {
  OverviewAnswer,
  OverviewClaim,
  OverviewDocument,
  OverviewRelation,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, controlClass } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { holderOf } from '../model/organization-lists';
import { BasisMark } from './basis-mark';
import { TypeGlyph } from './type-mark';

const FILE_MANAGER = { macos: 'finder', windows: 'explorer', linux: 'other' } as const;

function fileManager(): 'finder' | 'explorer' | 'other' {
  return typeof navigator === 'undefined' ? 'other' : FILE_MANAGER[gitHostPlatformFrom(navigator.userAgent)];
}

const fileName = (path: string) => path.split('/').pop() ?? path;

/** The newest ruling among an answer's claims. */
function ruledOutOn(answer: OverviewAnswer): string {
  let newest = '';
  for (const claim of answer.claims) if (claim.ruledOut && claim.ruledOut > newest) newest = claim.ruledOut;
  return newest;
}

export interface DetailMarks {
  /** The relation the selected row is about, scrolled to and marked. */
  relation: string | null;
  /** The selected row is an open question of this document. */
  questions: boolean;
}

/**
 * The selected row's whole document: its title and summary, each relation with every answer and the
 * claims behind it (basis, speaker, date and its age, the quote and its source), and its open
 * questions. Where accounts differ, a standing answer offers the one act a person makes here.
 */
export function OrganizationDetail({
  document,
  documents,
  marks,
  differing,
  rootPath,
  rulingBlockedReason,
  onRule,
  onShowDocument,
}: {
  document: OverviewDocument;
  documents: ReadonlyMap<string, OverviewDocument>;
  marks: DetailMarks;
  /** The relations of this document where accounts differ. */
  differing: ReadonlySet<string>;
  rootPath: string | null;
  rulingBlockedReason: string | null;
  onRule: (relation: OverviewRelation, answer: OverviewAnswer) => void;
  onShowDocument: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const scrollerRef = useRef<HTMLElement | null>(null);
  const linkClass = cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent' }), 'text-left');

  // The marked block's edge lands on the sticky title's lower edge, so whatever sits above the
  // block hides wholly behind the title's opaque ground and nothing shows cut. A block near the
  // document's end gets the room below it it needs to get there, and no more.
  useLayoutEffect(() => {
    const section = scrollerRef.current;
    const scroller = section?.parentElement;
    if (!section || !scroller) return;
    section.style.paddingBottom = '';
    const target = marks.relation
      ? section.querySelector<HTMLElement>(`[data-relation="${CSS.escape(marks.relation)}"]`)
      : marks.questions ? section.querySelector<HTMLElement>('[data-testid="organization-detail-questions"]') : null;
    const header = section.querySelector<HTMLElement>('[data-detail-title]');
    const wanted = target ? Math.max(0, target.offsetTop - section.offsetTop - (header?.offsetHeight ?? 0)) : 0;
    const reach = scroller.scrollHeight - scroller.clientHeight;
    if (wanted > reach && scroller.clientHeight > 0) section.style.paddingBottom = `${wanted - reach + 24}px`;
    scroller.scrollTop = wanted;
  }, [document.slug, marks.questions, marks.relation]);

  const titleOf = (slug: string) => documents.get(slug)?.title || slug;

  return (
    <section
      ref={scrollerRef}
      aria-live="polite"
      data-testid="organization-detail"
      data-slug={document.slug}
      className="flex min-w-0 max-w-[var(--measure-prose)] flex-col gap-5 pb-6"
    >
      <div data-detail-title className="sticky top-0 z-10 flex min-w-0 flex-col gap-1 bg-[color:var(--color-canvas)] pb-3 pt-1">
        <p className="flex items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
          <TypeGlyph type={document.type} />
          <span>{t(`types.${document.type}`)}</span>
        </p>
        <h2 data-testid="organization-detail-title" className="break-words text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
          {document.title || document.slug}
        </h2>
      </div>
      <header className="flex min-w-0 flex-col gap-1.5">
        {document.summary ? <p className="break-words text-body text-[color:var(--color-text-secondary)]">{document.summary}</p> : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
          {rootPath ? (
            <button type="button" data-testid="organization-reveal" onClick={() => void revealTauriVaultFile(rootPath, `${document.slug}.md`)} className={linkClass}>
              {t('reveal', { fileManager: fileManager() })}
            </button>
          ) : null}
        </div>
        {document.hasReading ? (
          <p data-testid="organization-detail-reading" className="text-label text-[color:var(--color-text-tertiary)]">{t('hasReading')}</p>
        ) : null}
      </header>
      {document.relations.map((relation) => (
        <RelationBlock
          key={relation.says}
          relation={relation}
          marked={marks.relation === relation.says}
          differs={differing.has(relation.says)}
          documents={documents}
          titleOf={titleOf}
          rulingBlockedReason={rulingBlockedReason}
          onRule={(answer) => onRule(relation, answer)}
          onShowDocument={onShowDocument}
        />
      ))}
      {document.openQuestions.length > 0 ? (
        <div
          data-testid="organization-detail-questions"
          className={cn('flex min-w-0 flex-col gap-2 rounded-card border px-3 py-2.5', marks.questions ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-1)]' : 'border-transparent')}
        >
          <h3 className="text-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">{t('openQuestions')}</h3>
          <ul className="flex min-w-0 flex-col gap-2">
            {document.openQuestions.map((question, index) => (
              <li key={index} className="flex min-w-0 flex-col gap-0.5">
                <span className="break-words text-body text-[color:var(--color-text-primary)]">{question.text}</span>
                {question.ask ? (
                  <button type="button" onClick={() => onShowDocument(question.ask!)} className={cn(linkClass, 'self-start')}>
                    {titleOf(question.ask)}
                  </button>
                ) : null}
              </li>
            ))}
          </ul>
        </div>
      ) : null}
    </section>
  );
}

function RelationBlock({
  relation,
  marked,
  differs,
  documents,
  titleOf,
  rulingBlockedReason,
  onRule,
  onShowDocument,
}: {
  relation: OverviewRelation;
  marked: boolean;
  differs: boolean;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
  rulingBlockedReason: string | null;
  onRule: (answer: OverviewAnswer) => void;
  onShowDocument: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const linkClass = cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent' }), 'text-left');
  const retiredWords = (answer: OverviewAnswer) => {
    switch (answer.retired) {
      case 'ruledOut': return t('ruledOut', { date: ruledOutOn(answer) });
      case 'replaced': return t('replaced');
      case 'ended': return t('ended');
      case 'history': return t('history');
      case 'olderWord': return t('olderWord');
      default: return null;
    }
  };
  return (
    <div
      data-relation={relation.says}
      data-marked={marked || undefined}
      data-differs={differs || undefined}
      className={cn(
        'flex min-w-0 flex-col gap-3 rounded-card border px-3 py-2.5',
        marked ? 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-1)]' : 'border-transparent',
      )}
    >
      <h3 className="text-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]">
        {t.has(`relations.${relation.says}`) ? t(`relations.${relation.says}`) : relation.says}
      </h3>
      {relation.answers.map((answer, index) => {
        const words = retiredWords(answer);
        const value = relation.says === 'state' && t.has(`states.${answer.answer}`) ? t(`states.${answer.answer}`) : answer.answer;
        return (
          <div key={`${answer.to ?? answer.answer}\u0000${index}`} data-testid="organization-answer" data-standing={answer.standing} className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              {answer.to ? (
                <button
                  type="button"
                  data-testid="organization-answer-value"
                  onClick={() => onShowDocument(answer.to!)}
                  className={cn(linkClass, 'text-body-lg', !answer.standing && 'line-through decoration-[color:var(--color-text-tertiary)]')}
                >
                  {answer.answer || titleOf(answer.to)}
                </button>
              ) : (
                <span
                  data-testid="organization-answer-value"
                  className={cn('break-words text-body-lg', answer.standing ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)] line-through')}
                >
                  {value}
                </span>
              )}
              {words ? <span data-testid="organization-answer-retired" className="text-label text-[color:var(--color-text-tertiary)]">{words}</span> : null}
              {differs && answer.standing ? (
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="organization-settle"
                  disabled={rulingBlockedReason !== null}
                  title={rulingBlockedReason ?? undefined}
                  onClick={() => onRule(answer)}
                  className="atlas-touch-floor ml-auto"
                >
                  {t('settle')}
                </Button>
              ) : null}
            </div>
            <ul className="flex min-w-0 flex-col gap-1.5">
              {answer.claims.map((claim, claimIndex) => (
                <ClaimLine key={claimIndex} claim={claim} documents={documents} titleOf={titleOf} />
              ))}
            </ul>
          </div>
        );
      })}
    </div>
  );
}

function ClaimLine({ claim, documents, titleOf }: {
  claim: OverviewClaim;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
}) {
  const t = useTranslations('organization');
  const format = useFormatter();
  const when = new Date(`${claim.when}T00:00:00`);
  const age = Number.isNaN(when.getTime()) ? null : format.relativeTime(when, { now: new Date() });
  const holder = claim.by ? holderOf(documents, claim.by) : '';
  return (
    <li data-testid="organization-claim" data-basis={claim.basis} className="flex min-w-0 flex-col gap-0.5">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 gap-y-0.5 text-label text-[color:var(--color-text-tertiary)]">
        <BasisMark basis={claim.basis} />
        {claim.by ? (
          <span data-testid="organization-claim-speaker" className="text-[color:var(--color-text-secondary)]">
            {titleOf(claim.by)}{holder ? ` · ${holder}` : ''}
          </span>
        ) : null}
        <span data-testid="organization-claim-when" className="tabular-nums">{claim.when}{age ? ` · ${age}` : ''}</span>
      </div>
      <p data-testid="organization-claim-quote" className="break-words text-body text-[color:var(--color-text-secondary)]">
        “{claim.quote}”
      </p>
      <div className="flex min-w-0 flex-wrap items-center gap-x-3 text-label">
        <Link
          to="/$locale/library/"
          search={{ tab: 'sources' }}
          data-testid="organization-claim-source"
          title={claim.source}
          className={cn(controlClass({ shape: 'link', size: 'md', tone: 'accent' }), 'font-mono')}
        >
          {fileName(claim.source)}
        </Link>
        {claim.quoteChecked ? null : (
          <span data-testid="organization-claim-unchecked" className="text-[color:var(--color-status-warning)]">{t('quoteUnchecked')}</span>
        )}
      </div>
    </li>
  );
}
