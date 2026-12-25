import { useLayoutEffect, useRef, type ReactNode } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { revealTauriVaultFile } from '@/shared/lib/vault-folder/native-vault/tauri-vault-location';
import type {
  OrganizationRuling,
  OverviewAnswer,
  OverviewDocument,
  OverviewRelation,
} from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { useRevealFailure } from '@/shared/lib/failures/reveal-failure';
import { Button, controlClass, useToast } from '@/shared/ui';

import { factName, relationLabel, type RelationWords } from '@/shared/lib/organization/relation-label';
import { ruledOutOn } from '@/shared/lib/organization/ruled-out';
import { useDayWords } from '@/shared/lib/organization/use-day-words';
import { useGoalMeasures } from '../model/use-goal-measures';
import { todayStamp } from '../model/use-organization-overview';
import { ClaimLine, ownSummary, StepMark } from '@/widgets/organization-claim';
import { PROMISE_OUTCOMES } from '@/widgets/organization-hand-form';
import { markOf, type CertaintyIndex, type CertaintyReason } from '../model/answer-certainty';
import { GoalMeasures } from './GoalMeasures';
import { fileManager } from '@/shared/lib/desktop-shell/file-manager';
import { OrganizationTypeGlyph } from '@/shared/ui/marks/organization-type-glyph';


/**
 * The box every block of the detail shares, so the title, the summary, a goal's measures and each
 * relation start their text on one line: a relation's box shows its edge only when it is marked.
 */
const DETAIL_BLOCK = 'border border-transparent px-3';
/** In the page's body the blocks reach its edges, with a line under each. */
const BODY_EDGES = 'px-6 @[44rem]/detail:pr-10';
const BODY_BLOCK = cn(BODY_EDGES, 'border-b border-[color:var(--color-divider)] py-4');
/**
 * Where the detail's blocks (a goal's measures, each relation, the open questions) are laid: one column, and two
 * once the detail itself is wide enough for two readable ones, so a wide window is used and no block is split.
 */
const DETAIL_FLOW = 'flex min-w-0 flex-col gap-5 @[60rem]/detail:block @[60rem]/detail:columns-2 @[60rem]/detail:gap-x-8 @[60rem]/detail:[&>*]:mb-5 @[60rem]/detail:[&>*]:break-inside-avoid';

const MARKED = 'bg-[color:var(--color-overlay-1)]';
const MARKED_EDGE = 'border-[color:var(--color-border-strong)]';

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
  onPutBack,
  onRecordOutcome,
  onShowDocument,
  back,
  body,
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
  onPutBack: (relation: OverviewRelation, ruling: OrganizationRuling) => void;
  /** Asks how this promise ended; the page holds the form, so a new read of the folder never takes it away. */
  onRecordOutcome: () => void;
  onShowDocument: (slug: string) => void;
  /** Present when the document was opened from the meeting brief or the report, which it returns to. */
  back?: { to: 'brief' | 'report'; onBack: () => void };
  /**
   * Set where the detail is the right side of the page's body. `comparison` is the marked relation
   * drawn as its answers side by side, first under the title, when they differ.
   */
  body?: { comparison: ReactNode };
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

  const titleOf = (slug: string) => documents.get(slug)?.title || slug;
  const summary = ownSummary(document);
  // A goal's measures are read beside the overview, which leaves them out of its relations; each
  // new read of the folder (a new map of its documents) reads them again.
  const measures = useGoalMeasures(rootPath, document.type === 'goal' ? document.slug : null, documents);

  const reveal = rootPath ? (
    <button type="button" data-testid="organization-reveal" onClick={() => void revealTauriVaultFile(rootPath, `${document.slug}.md`).catch((error: unknown) => toast.show(revealFailure(error), 'error'))} className={body ? controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong', className: 'ml-auto' }) : linkClass}>
      {t('reveal', { fileManager: fileManager() })}
    </button>
  ) : null;

  return (
    <section
      ref={scrollerRef}
      aria-live="polite"
      data-testid="organization-detail"
      data-slug={document.slug}
      className={cn('@container/detail flex min-w-0 flex-col', !body && 'gap-5 pb-6')}
    >
      <div data-detail-title className={cn('sticky top-0 z-10 flex min-w-0 flex-col gap-1', body ? cn(BODY_EDGES, 'border-b border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] py-3.5') : cn(DETAIL_BLOCK, 'bg-[color:var(--color-canvas)] pt-1 pb-3'))}>
        {back ? (
          <button type="button" data-testid={`organization-back-to-${back.to}`} onClick={back.onBack} className={cn(linkClass, 'self-start pb-1')}>
            {back.to === 'brief' ? t('meeting.backToBrief') : t('report.back')}
          </button>
        ) : null}
        <div className={cn('flex min-w-0 justify-between gap-3', body ? 'flex-wrap items-center' : 'items-end')}>
          <div className="flex min-w-0 flex-col gap-1">
            <p className="flex items-center gap-1.5 text-label text-[color:var(--color-text-tertiary)]">
              <OrganizationTypeGlyph type={document.type} />
              <span>{t(`types.${document.type}`)}</span>
            </p>
            <h2 tabIndex={-1} data-testid="organization-detail-title" className="break-words outline-none text-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">
              {document.title || document.slug}
            </h2>
          </div>
          {body ? reveal : null}
          {/* Beside the title, which stays in view when the document opens on an answer further down. */}
          {rootPath && isOpenPromise(document) ? (
            <Button size="sm" variant="outline" className="flex-none" data-testid="organization-record-outcome" aria-haspopup="dialog" onClick={onRecordOutcome}>
              {t('promise.record')}
            </Button>
          ) : null}
        </div>
      </div>
      {body?.comparison ? <div data-relation={marks.relation ?? undefined} data-marked data-differs>{body.comparison}</div> : null}
      {!body || summary || document.hasReading ? (
        <header className={cn('flex min-w-0 flex-col gap-1.5', body ? BODY_BLOCK : DETAIL_BLOCK)}>
          {summary ? <p data-testid="organization-detail-summary" className="max-w-[var(--measure-prose)] break-words text-body text-[color:var(--color-text-secondary)]">{summary}</p> : null}
          {body ? null : <div className="flex flex-wrap items-center gap-x-4 gap-y-1 pt-1">{reveal}</div>}
          {document.hasReading ? (
            <p data-testid="organization-detail-reading" className="text-label text-[color:var(--color-text-tertiary)]">{t('hasReading')}</p>
          ) : null}
        </header>
      ) : null}
      <div className={body ? 'flex min-w-0 flex-col' : DETAIL_FLOW}>
        {!body ? <GoalMeasures goal={document.slug} measures={measures} today={todayStamp()} />
          : measures.length > 0 ? <div className="border-b border-[color:var(--color-divider)] px-3 py-3"><GoalMeasures goal={document.slug} measures={measures} today={todayStamp()} /></div> : null}
        {document.relations.filter((relation) => !body?.comparison || relation.says !== marks.relation).map((relation) => (
          <RelationBlock
            key={relation.says}
            slug={document.slug}
            isBody={body !== undefined}
            certainty={certainty}
            relation={relation}
            marked={marks.relation === relation.says}
            differs={differing.has(relation.says)}
            documents={documents}
            titleOf={titleOf}
            rulingBlockedReason={rulingBlockedReason}
            onRule={(answer) => onRule(relation, answer)}
            onPutBack={(ruling) => onPutBack(relation, ruling)}
            onShowDocument={onShowDocument}
          />
        ))}
        {document.openQuestions.length > 0 ? (
          <div
            data-testid="organization-detail-questions"
            className={cn('flex min-w-0 flex-col gap-2', body ? BODY_BLOCK : cn(DETAIL_BLOCK, 'rounded-card py-2.5'), marks.questions && MARKED, marks.questions && !body && MARKED_EDGE)}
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
    </section>
  );
}

function RelationBlock({
  slug,
  isBody,
  certainty,
  relation,
  marked,
  differs,
  documents,
  titleOf,
  rulingBlockedReason,
  onRule,
  onPutBack,
  onShowDocument,
}: {
  slug: string;
  isBody: boolean;
  certainty: CertaintyIndex;
  relation: OverviewRelation;
  marked: boolean;
  differs: boolean;
  documents: ReadonlyMap<string, OverviewDocument>;
  titleOf: (slug: string) => string;
  rulingBlockedReason: string | null;
  onRule: (answer: OverviewAnswer) => void;
  onPutBack: (ruling: OrganizationRuling) => void;
  onShowDocument: (slug: string) => void;
}) {
  const t = useTranslations('organization');
  const format = useFormatter();
  const dayWords = useDayWords();
  const linkClass = cn(controlClass({ shape: 'link', size: 'lg', tone: 'accent' }), 'text-left');
  const why = (reason: CertaintyReason) => (reason.kind === 'differ'
    ? t('steps.why.differ', { answers: reason.answers.map(dayWords).join(', ') })
    : t(reason.fresh ? 'steps.why.fresh' : 'steps.why.stale', {
      voices: reason.voices,
      date: format.dateTime(new Date(`${reason.newest}T00:00:00`), { month: 'short', day: 'numeric' }),
      window: reason.windowDays,
    }));
  const label = relationLabel(relation.says, t.raw('relations') as RelationWords);
  const fact = factName(relation.says);
  const retiredWords = (answer: OverviewAnswer) => {
    switch (answer.retired) {
      case 'ruledOut': return t('ruledOut', { date: dayWords(ruledOutOn(answer)) });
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
        'flex min-w-0 flex-col gap-3',
        isBody ? BODY_BLOCK : cn(DETAIL_BLOCK, 'rounded-card py-2.5'),
        marked && MARKED,
        marked && !isBody && MARKED_EDGE,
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
        const value = relation.says === 'state' && t.has(`states.${answer.answer}`) ? t(`states.${answer.answer}`) : dayWords(answer.answer);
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
              {answer.ruling ? (
                <Button
                  size="sm"
                  variant="ghost"
                  data-testid="organization-put-back"
                  waiting={rulingBlockedReason !== null}
                  title={rulingBlockedReason ?? undefined}
                  onClick={() => onPutBack(answer.ruling!)}
                  className="ml-auto"
                >
                  {t('putBack')}
                </Button>
              ) : null}
              {differs && answer.standing ? (
                <Button
                  size="sm"
                  variant="outline"
                  data-testid="organization-settle"
                  waiting={rulingBlockedReason !== null}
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
