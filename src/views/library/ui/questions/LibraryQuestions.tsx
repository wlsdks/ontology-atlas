import type { useTranslations } from 'use-intl';
import { useId } from 'react';
import type { RetainedAnswer } from '@/features/library';
import type { AnswerReview } from '@/shared/lib/open-vault/library-protocol';
import { cn } from '@/shared/lib/cn';
import { Chip } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';
import type { AnswerRewrite } from '../../lib/questions/answer-rewrites';
import { answerNews } from '../../model/questions/answer-band';
import { StateBadge } from '../index-column/StateBadge';
import { AgentDoor } from '../agent/AgentDoor';

/**
 * Saved questions inside step three of the spine; the list slot holds `answers.empty` while nothing
 * is saved. The heading is `text-title` because the stage owns the display step. Rows follow the
 * wiki row anatomy (`LibraryShelf`); hover moves border and ink.
 */
export function LibraryQuestions({ answers, reviews, rewrites, onOpen, onAsk, askBlockedReason, askBlockedReasonId, agentDoor = false, headingHidden = false, t }: {
  answers: readonly RetainedAnswer[];
  /** The answers that ask to be looked at again, by slug. */
  reviews: ReadonlyMap<string, AnswerReview>;
  rewrites: ReadonlyMap<string, AnswerRewrite>;
  onOpen: (slug: string) => void;
  onAsk: (() => void) | null;
  /**
   * Why Ask cannot run, when it cannot. Availability is a state with its reason, so Ask is drawn whenever
   * there is a press or a reason; `null` on both means no true sentence exists and the control stays absent.
   */
  askBlockedReason: string | null;
  /**
   * Where that sentence is already printed, when another card on the landing owns it: given an id, Ask
   * stays present, disabled and described by that paragraph instead of drawing a second copy.
   */
  askBlockedReasonId?: string | null;
  /**
   * Whether the reason this block prints earns a door to `/agents`; when another card owns the sentence,
   * that card carries the door. False on the web.
   */
  agentDoor?: boolean;
  /**
   * The host already names this section, so the heading stays for the accessibility tree and leaves
   * the screen.
   */
  headingHidden?: boolean;
  t: ReturnType<typeof useTranslations<'library'>>;
}) {
  const observationId = useId();
  /* A stable id, not a generated one: step two's Check the wiki points at this paragraph
     whenever this block is the card printing the landing's availability sentence. */
  const askReasonId = 'library-questions-ask-blocked';
  const askBlocked = onAsk === null ? askBlockedReason : null;
  /* Printed here only when no other card on the landing is printing it. */
  const askBlockedBelow = askBlocked && !askBlockedReasonId ? askBlocked : null;
  return (
    <section data-testid="library-questions" aria-labelledby="library-questions-title">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0 flex-1">
          <h2 id="library-questions-title" className={headingHidden ? 'sr-only' : 'text-title font-[var(--font-weight-signature)] leading-title text-[color:var(--color-text-primary)]'}>
            {t('answers.title')}
          </h2>
          <p className={headingHidden ? 'text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]' : 'mt-2 text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]'}>{t('answers.lede')}</p>
        </div>
        {onAsk || askBlocked ? (
          /*
           * The Library's chip grammar, shared with `library-compile-popover-run` and the strip's doors; a
           * `Button sm` would mix two grammars in one popover.
           */
          <Chip
            className="max-w-full"
            tone="strong"
            hoverSurface="lift"
            hoverBorder="strong"
            data-testid="library-questions-ask"
            disabled={onAsk === null}
            /* Tied to its reason, not merely near it: a disabled button leaves the tab
               order, so the sentence is otherwise reachable only by reading on. It points
               at whichever card on this landing prints that sentence. */
            aria-describedby={askBlocked ? (askBlockedReasonId ?? askReasonId) : undefined}
            onClick={onAsk ?? undefined}
          >
            {t('answers.ask')}
          </Chip>
        ) : null}
      </div>
      {askBlockedBelow ? (
        <p
          id={askReasonId}
          data-testid="library-questions-ask-blocked"
          data-landing-blocked-reason="true"
          /*
           * The grade the landing and the source pane give this sentence: it explains a refused press and may
           * not be the smallest text on the card.
           */
          className="mt-2 text-label leading-body text-[color:var(--color-text-tertiary)] [word-break:keep-all]"
        >
          {askBlockedBelow}
        </p>
      ) : null}
      {/* The door to the destination that sentence named, in the rail's own word, so door and tile read as one place. */}
      {askBlockedBelow && agentDoor ? (
        <p className="mt-2">
          <AgentDoor testId="library-questions-ask-blocked-door" />
        </p>
      ) : null}
      {answers.length ? (
        <ul className="mt-6 flex flex-col gap-2">
          {answers.map((answer) => {
            const isWaiting = rewrites.get(answer.slug)?.phase === 'ready';
            const asks = reviews.get(answer.slug);
            const moved = asks ? answerNews(asks, (slug) => slug) : [];
            const news = moved.length > 1 ? 'mixed' : moved[0]?.kind ?? null;
            const describedBy = `${observationId}-${encodeURIComponent(answer.slug)}`;
            return (
              <li key={answer.slug}>
                <button
                  type="button"
                  data-testid={`library-question-${answer.slug}`}
                  aria-describedby={describedBy}
                  onClick={() => onOpen(answer.slug)}
                  className={controlClass({
                    shape: 'row',
                    size: 'lg',
                    tone: 'strong',
                    hoverInk: 'strong',
                    hoverBorder: 'strong',
                    className: cn(
                      'border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-2)] px-3 py-2.5',
                      'transition-[box-shadow,background-color,border-color,color]',
                      'active:bg-[color:var(--color-overlay-3)] active:shadow-[var(--shadow-control-press)]',
                    ),
                  })}
                >
                  <span className="min-w-0 flex-1 truncate">{answer.title}</span>
                </button>
                {/* What waits on the person: a new answer, else what moved since this one; and a count of alternatives. */}
                <div id={describedBy} className="mt-1 flex flex-wrap items-center gap-x-2 gap-y-1 text-caption leading-body text-[color:var(--color-text-tertiary)]">
                  {isWaiting ? (
                    <span data-testid="answer-waiting" className="text-[color:var(--color-text-primary)]">{t('answers.band.arrived')}</span>
                  ) : news ? (
                    <StateBadge tone="warning" testId="answer-review">{t(`answers.band.asks.${news}`)}</StateBadge>
                  ) : null}{' '}
                  {answer.alternatives > 1 ? <span>{t('answers.alternatives', { count: answer.alternatives })}{' '}</span> : null}
                  {/* A thread whose earlier answer is missing is a broken edge, not a
                      footnote — the same grade as a missing source. */}
                  {answer.historyProblem ? (
                    <StateBadge tone="warning" testId="answer-history-problem">
                      {t('answers.historyProblem')}
                    </StateBadge>
                  ) : null}
                </div>
              </li>
            );
          })}
        </ul>
      ) : <p className="mt-4 text-body leading-body text-[color:var(--color-text-secondary)] [word-break:keep-all]" data-testid="library-questions-invitation">{t('answers.empty')}</p>}
      {/*
        The provenance caveat is about observations that exist. With nothing saved it was a
        paragraph explaining the limits of a measurement nobody has taken — and step three
        is now a card, where a line that says nothing costs the list its room.
      */}
      {answers.length ? (
        <p className="mt-4 text-caption leading-body text-[color:var(--color-text-tertiary)]">{t('answers.provenance')}</p>
      ) : null}
    </section>
  );
}
