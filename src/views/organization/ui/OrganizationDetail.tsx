import { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import type {
  OverviewAnswer,
  OverviewDocument,
  OverviewRelation,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useRevealFailure } from '@/shared/lib/failures/reveal-failure';
import { Button, controlClass, useToast } from '@/shared/ui';

import { factName, relationLabel, type RelationWords } from '@/shared/lib/organization/relation-label';
import { ruledOutOn } from '@/shared/lib/organization/ruled-out';
import { useGoalMeasures } from '../model/use-goal-measures';
import { todayStamp } from '../model/use-organization-overview';
import { ClaimLine, ownSummary, StepMark } from '@/widgets/organization-claim';
import { ClosePromiseDialog, PROMISE_OUTCOMES, type PromiseChange } from '@/widgets/organization-hand-form';
import { markOf, type CertaintyIndex, type CertaintyReason } from '../model/answer-certainty';
import { GoalMeasures } from './GoalMeasures';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';


/**
 * The box every block of the detail shares, so the title, the summary, a goal's measures and each
 * relation start their text on one line: a relation's box shows its edge only when it is marked.
 */
const DETAIL_BLOCK = 'border border-transparent px-3';
/**
 * Where the detail's blocks (a goal's measures, each relation, the open questions) are laid: one column, and two
 * once the detail itself is wide enough for two readable ones, so a wide window is used and no block is split.
 */
const DETAIL_FLOW = 'flex min-w-0 flex-col gap-5 @[60rem]/detail:block @[60rem]/detail:columns-2 @[60rem]/detail:gap-x-8 @[60rem]/detail:[&>*]:mb-5 @[60rem]/detail:[&>*]:break-inside-avoid';

/** A promise nobody has said is done or dropped, as the crate reads it (`is_closed_state`). */
function isOpenPromise(document: OverviewDocument): boolean {
  if (document.type !== 'commitment') return false;
  const state = document.relations.find((relation) => relation.says === 'state');
  return !state?.answers.some((answer) => answer.standing && (PROMISE_OUTCOMES as readonly string[]).includes(answer.answer));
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
  certainty,
  rulingBlockedReason,
  onRule,
  onPromiseChange,
  onShowDocument,
  back,
}: {
  document: OverviewDocument;
  documents: ReadonlyMap<string, OverviewDocument>;
  marks: DetailMarks;
  /** The relations of this document where accounts differ. */
  differing: ReadonlySet<string>;
  rootPath: string | null;
  /** How sure each standing answer of the folder is; empty until it is read. */
  certainty: CertaintyIndex;
  rulingBlockedReason: string | null;
  onRule: (relation: OverviewRelation, answer: OverviewAnswer) => void;
  /** Reads the folder again once a promise's ending was recorded here, or taken back. */
  onPromiseChange: (change: PromiseChange) => Promise<unknown>;
  onShowDocument: (slug: string) => void;
  /** Present when the document was opened from the meeting brief or the report, which it returns to. */
  back?: { to: 'brief' | 'report'; onBack: () => void };
}) {
  const t = useTranslations('organization');
  const toast = useToast();
  const revealFailure = useRevealFailure();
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

  const titleRef = useRef<HTMLHeadingElement | null>(null);
  const focusIntent = useFocusIntent();
  const [endingSlug, setEndingSlug] = useState<string | null>(null);
  const roles = useMemo(() => [...documents.values()].filter((entry) => entry.type === 'role').map(({ slug, title }) => ({ slug, title: title || slug })), [documents]);

  const titleOf = (slug: string) => documents.get(slug)?.title || slug;
  const summary = ownSummary(document);
  // A goal's measures are read beside the overview, which leaves them out of its relations; each
  // new read of the folder (a new map of its documents) reads them again.
  const measures = useGoalMeasures(rootPath, document.type === 'goal' ? document.slug : null, documents);

  return (
    <section
      ref={scrollerRef}
      aria-live="polite"
      data-testid="organization-detail"
      data-slug={document.slug}
      className="@container/detail flex min-w-0 flex-col gap-5 pb-6"
    >
      <div data-detail-title className={cn(DETAIL_BLOCK, 'sticky top-0 z-10 flex min-w-0 flex-col gap-1 bg-[color:var(--color-canvas)] pb-3 pt-1')}>
        {back ? (
          <button type="button" data-testid={`organization-back-to-${back.to}`} onClick={back.onBack} className={cn(linkClass, 'self-start pb-1')}>
            {back.to === 'brief' ? t('meeting.backToBrief') : t('report.back')}
          </button>
        ) : null}
        <div className="flex min-w-0 items-end justify-between gap-3">
          <div className="flex min-w-0 flex-col gap-1">
            <p className="flex items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
              <OrganizationTypeGlyph type={document.type} />
              <span>{t(`types.${document.type}`)}</span>
            </p>
            <h2 ref={titleRef} tabIndex={-1} data-testid="organization-detail-title" className="break-words outline-none text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {document.title || document.slug}
            </h2>
          </div>
          {/* Beside the title, which stays in view when the document opens on an answer further down. */}
          {rootPath && isOpenPromise(document) ? (
            <Button size="sm" variant="outline" className="flex-none" data-testid="organization-record-outcome" aria-haspopup="dialog" onClick={() => setEndingSlug(document.slug)}>
              {t('promise.record')}
            </Button>
          ) : null}
        </div>
      </div>
      <header className={cn(DETAIL_BLOCK, 'flex min-w-0 flex-col gap-1.5')}>
        {summary ? <p data-testid="organization-detail-summary" className="max-w-[var(--measure-prose)] break-words text-body text-[color:var(--color-text-secondary)]">{summary}</p> : null}
        <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">
          {rootPath ? (
            <button type="button" data-testid="organization-reveal" onClick={() => void revealTauriVaultFile(rootPath, `${document.slug}.md`).catch((error: unknown) => toast.show(revealFailure(error), 'error'))} className={linkClass}>
              {t('reveal', { fileManager: fileManager() })}
            </button>
          ) : null}
        </div>
        {document.hasReading ? (
          <p data-testid="organization-detail-reading" className="text-label text-[color:var(--color-text-tertiary)]">{t('hasReading')}</p>
        ) : null}
      </header>
      <div className={DETAIL_FLOW}>
        <GoalMeasures goal={document.slug} measures={measures} today={todayStamp()} />
        {document.relations.map((relation) => (
          <RelationBlock
            key={relation.says}
            slug={document.slug}
            certainty={certainty}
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
            className={cn(DETAIL_BLOCK, 'flex min-w-0 flex-col gap-2 rounded-card py-2.5', marks.questions && 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-1)]')}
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
      </div>
      {rootPath && endingSlug === document.slug ? (
        <ClosePromiseDialog
          promise={{ slug: document.slug, title: document.title || document.slug }}
          roles={roles}
          rootPath={rootPath}
          onChanged={onPromiseChange}
          onRecorded={() => {
            setEndingSlug(null);
            focusIntent.focus(titleRef, { preventScroll: true });
          }}
          onClose={() => setEndingSlug(null)}
        />
      ) : null}
    </section>
  );
}

function RelationBlock({
  slug,
  certainty,
  relation,
  marked,
  differs,
  documents,
  titleOf,
  rulingBlockedReason,
  onRule,
  onShowDocument,
}: {
  slug: string;
  certainty: CertaintyIndex;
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
  const format = useFormatter();
  const linkClass = cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent' }), 'text-left');
  const why = (reason: CertaintyReason) => (reason.kind === 'differ'
    ? t('steps.why.differ', { answers: reason.answers.join(', ') })
    : t(reason.fresh ? 'steps.why.fresh' : 'steps.why.stale', {
      voices: reason.voices,
      date: format.dateTime(new Date(`${reason.newest}T00:00:00`), { month: 'short', day: 'numeric' }),
      window: reason.windowDays,
    }));
  const label = relationLabel(relation.says, t.raw('relations') as RelationWords);
  const fact = factName(relation.says);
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
        DETAIL_BLOCK,
        'flex min-w-0 flex-col gap-3 rounded-card py-2.5',
        marked && 'border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-1)]',
      )}
    >
      <h3
        aria-label={fact === null ? undefined : `${t('relations.fact')} · ${fact}`}
        className="text-label font-[var(--font-weight-strong)] text-[color:var(--color-text-secondary)]"
      >
        {label}
      </h3>
      {relation.answers.map((answer, index) => {
        const words = retiredWords(answer);
        const value = relation.says === 'state' && t.has(`states.${answer.answer}`) ? t(`states.${answer.answer}`) : answer.answer;
        const mark = markOf(certainty, slug, relation.says, answer);
        return (
          <div key={`${answer.to ?? answer.answer}\u0000${index}`} data-testid="organization-answer" data-standing={answer.standing} className="flex min-w-0 flex-col gap-1.5">
            <div className="flex min-w-0 flex-wrap items-baseline gap-x-3 gap-y-1">
              {mark ? <StepMark step={mark.step} reason={why(mark.reason)} className="self-center" /> : null}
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
                  className="ml-auto"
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
