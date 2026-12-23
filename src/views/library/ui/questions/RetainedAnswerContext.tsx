import type { useTranslations } from 'use-intl';
import type { RefObject } from 'react';
import type { AnswerObservation } from '@/features/library';
import type { FailureCopy } from '@/shared/lib/failures/use-failure-sentence';
import type { AnswerHistoryProblem } from '@/shared/lib/open-vault/library-protocol';
import { Button, Disclosure, Tooltip, controlClass } from '@/shared/ui';
import { AgentDoor } from '../agent/AgentDoor';

/** Another answer to the same question: its own first sentence, and when it was written. */
export interface AnswerLink {
  slug: string;
  says: string;
  when: string | null;
}

/** Above an answer another one replaced: that it is an earlier one, and the way to what is true now. */
export function ReplacedAnswerContext({ current, onOpen, t }: {
  current: AnswerLink;
  onOpen: (slug: string) => void;
  t: ReturnType<typeof useTranslations<'library'>>;
}) {
  return (
    <section data-testid="replaced-answer-context" className="mx-auto mt-4 w-full max-w-[var(--measure-doc-column)] px-10" aria-label={t('answers.evidence')}>
      <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2 border-b border-[color:var(--color-divider)] pb-4 [&_p]:[word-break:keep-all]">
        <div className="min-w-0 flex-1">
          <p className="text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{t('answers.replaced')}</p>
          <p className="text-label leading-body text-[color:var(--color-text-tertiary)]">{t('answers.currentSays', { answer: current.says })}</p>
        </div>
        <Button size="sm" variant="outline" className="max-w-full" data-testid="answer-open-current" onClick={() => onOpen(current.slug)}>
          {t('answers.openCurrent')}
        </Button>
      </div>
    </section>
  );
}

/**
 * One line above the body says what the observation found, which files, and the press that acts on
 * it, then the earlier answers this one replaced. The history state and the error stay on the row
 * since they change what the page is.
 */
export function RetainedAnswerContext({ observation, phase, historyProblem = null, earlier, onOpen, onRefresh, refreshButtonRef, agentDoor = false, historyBlocked = false, error, t }: {
  observation: AnswerObservation;
  phase: string;
  historyProblem?: AnswerHistoryProblem | null;
  /** The answers this one replaced, newest first. */
  earlier: readonly AnswerLink[];
  onOpen: (slug: string) => void;
  onRefresh: (() => void) | null;
  refreshButtonRef?: RefObject<HTMLButtonElement | null>;
  /** Whether `answers.refreshUnavailable` earns a door to `/agents`. False on the web. */
  agentDoor?: boolean;
  /**
   * The page already knows this press would throw: a malformed thread edge reads `answers.historyProblem`
   * on the index card. Set from the predicate `prepareAnswerRefresh` refuses on, so the two cannot disagree.
   */
  historyBlocked?: boolean;
  /**
   * The translated sentence, and the English fact behind it. Typed rather than `string | null`
   * because `string` is what let `error.message` reach the page body in the first place.
   */
  error: FailureCopy | null;
  t: ReturnType<typeof useTranslations<'library'>>;
}) {
  const working = phase === 'preparing' || phase === 'running' || phase === 'saving';
  const refusable = onRefresh !== null && !historyBlocked;
  const files = (['changed', 'missing', 'added', 'rewritten'] as const).flatMap((kind) => observation[kind]);
  return (
    /*
     * The column is the line: `--measure-doc-column` already ends lines where the body does, so no `ch`
     * cap on each `p`. `[&_p]:[word-break:keep-all]` stops Hangul breaking between syllables.
     */
    <section data-testid="retained-answer-context" className="mx-auto mt-4 w-full max-w-[var(--measure-doc-column)] [&_p]:[word-break:keep-all] px-10" aria-label={t('answers.evidence')}>
      <div role="group" aria-label={t('answers.refresh')} className="border-b border-[color:var(--color-divider)] pb-4">
        <p role="status" aria-live="polite" className="sr-only">{working ? t(`answers.phase.${phase}`) : ''}</p>
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-2">
          {/* The group's lede and the observation are one sentence at `text-label`, the grade a sentence
             explaining a control gets (`.claude/rules/design.md`); `id` keeps it the element the refresh is
             described by. */}
          <p
            id="answer-refresh-lede"
            data-testid="answer-evidence-state"
            data-state={observation.state}
            className="min-w-0 flex-1 text-label leading-body text-[color:var(--color-text-secondary)]"
          >
            {t(`answers.state.${observation.state}`)}
            {files.length ? (
              <span data-testid="answer-evidence-files" title={files.join('\n')} className="text-[color:var(--color-text-tertiary)]">
                {' · '}{files.map((path) => path.slice(path.lastIndexOf('/') + 1)).join(', ')}
              </span>
            ) : null}
          </p>
          <span className="flex flex-none flex-wrap items-center gap-2">
            {/* The refresh is disabled without a connected agent, so this is the only live control in that state and stands first. */}
            {agentDoor && onRefresh === null ? <AgentDoor testId="answer-refresh-blocked-door" /> : null}
            <Tooltip content={t('answers.refreshHint')}>
              <Button
                ref={refreshButtonRef}
                className="max-w-full"
                size="sm"
                variant="outline"
                disabled={working || !refusable}
                /* The reason moves with the control: when the thread edge is broken, the sentence
                   the button is described by is the one that says so, not the observation. */
                aria-describedby={historyBlocked ? 'answer-refresh-blocked-history' : 'answer-refresh-lede'}
                onClick={refusable ? onRefresh ?? undefined : undefined}
                data-testid="answer-refresh-start"
              >{t(working ? `answers.phase.${phase}` : 'answers.refresh')}</Button>
            </Tooltip>
          </span>
        </div>
        {onRefresh === null ? <p data-testid="answer-refresh-unavailable" className="mt-2 text-label leading-body text-[color:var(--color-text-tertiary)]">{t('answers.refreshUnavailable')}</p> : null}
        {/*
          The reason the press is not offered, on the row that holds the press. It carries the
          index card's own `answers.historyProblem` opening, so a reader meets one wording for one fact.
        */}
        {historyBlocked ? (
          <p
            id="answer-refresh-blocked-history"
            data-testid="answer-refresh-blocked-history"
            className="mt-2 text-label leading-body text-[color:var(--color-text-tertiary)]"
          >
            {t('answers.refreshBlockedHistory')}
          </p>
        ) : historyProblem ? (
          <p data-testid="answer-history-problem-line" className="mt-2 text-label leading-body text-[color:var(--color-text-tertiary)]">
            {t(historyProblem === 'missing' ? 'answers.historyMissing' : 'answers.historyBroken')}
          </p>
        ) : null}
        {/* `data-failure-detail` is where the English goes: a developer reads the attribute, a
            reader reads the sentence. It is never rendered. */}
        {error ? <p role="alert" data-testid="answer-refresh-error" data-failure-detail={error.detail ?? undefined} className="mt-2 text-body leading-body text-[color:var(--color-text-primary)]">{error.sentence}</p> : null}
        {earlier.length > 0 ? (
          <Disclosure className="mt-2" summary={t('answers.earlier', { count: earlier.length })} summaryTestId="answer-earlier">
            <ul className="mt-1 flex flex-col">
              {earlier.map((answer) => (
                <li key={answer.slug} className="flex min-w-0 items-baseline gap-3">
                  <button
                    type="button"
                    data-testid="answer-earlier-open"
                    onClick={() => onOpen(answer.slug)}
                    className={controlClass({ shape: 'link', size: 'md', tone: 'secondary', hoverInk: 'strong', className: 'min-w-0 flex-1 text-left' })}
                  >
                    <span className="truncate">{answer.says}</span>
                  </button>
                  {answer.when ? <span className="flex-none text-label tabular-nums text-[color:var(--color-text-tertiary)]">{answer.when}</span> : null}
                </li>
              ))}
            </ul>
          </Disclosure>
        ) : null}
      </div>
    </section>
  );
}

/** Leaving, after the answer rather than before it. */
export function RetainedAnswerFooter({ onHome, t }: {
  onHome: () => void;
  t: ReturnType<typeof useTranslations<'library'>>;
}) {
  return (
    <section data-testid="retained-answer-footer" className="mx-auto mt-6 w-full max-w-[var(--measure-doc-column)] pb-8 px-10">
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2 border-t border-[color:var(--color-divider)] pt-4">
        <button
          type="button"
          onClick={onHome}
          data-testid="answer-back-home"
          className={controlClass({ shape: 'link', tone: 'muted', hoverInk: 'strong', className: 'text-body' })}
        >
          {t('answers.back')}
        </button>
      </div>
    </section>
  );
}
