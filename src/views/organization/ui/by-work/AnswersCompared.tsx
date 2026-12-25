import { Fragment, useId, useLayoutEffect, useRef, useState, type CSSProperties, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useSwapHeight } from '@/shared/lib/render-timing/use-presence';
import type { OverviewAnswer, OverviewClaim } from '@/shared/lib/vault-folder/native-vault/tauri-organization';
import { Button, controlClass } from '@/shared/ui';
import { BasisMark, ClaimSource } from '@/widgets/organization-claim';

import { answerInQuote, answersFitAcross, answersStandLarge, claimRows, type ComparedAnswer } from '../../model/answers-compared';
import type { BandWords } from './use-band-words';

const MORE = controlClass({ shape: 'link', size: 'lg', tone: 'secondary', hoverInk: 'strong' });
const LINE = 'border-t border-[color:var(--color-divider)]';
/** A band's own width decides the narrow form; in a document's detail the first column keeps its width. */
const ACROSS = 'grid grid-cols-[9rem_repeat(var(--answers),minmax(0,1fr))] @max-[60rem]/bands:grid-cols-[7.5rem_repeat(var(--answers),minmax(0,1fr))]';
const EDGE = 'pr-10 @max-[60rem]/bands:pr-6';
const CELL = 'min-w-0 border-l border-[color:var(--color-divider)] pl-[calc(1.5rem-1px)]';

/** The element's width in the reader's own 16 px steps, so larger text counts as less room. */
function useWidth() {
  const ref = useRef<HTMLDivElement>(null);
  const [width, setWidth] = useState(0);
  useLayoutEffect(() => {
    const element = ref.current;
    if (!element) return undefined;
    const measure = () => setWidth((element.clientWidth * 16) / (Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16));
    measure();
    if (typeof ResizeObserver === 'undefined') return undefined;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);
  return { ref, width };
}

/**
 * Where people or papers gave different answers to one question: the answers stand across, in the
 * order each was first given, and what was said stands down, oldest first, under the answer it
 * gives. The one act is saying which answer is right. Five answers, or too little room for a column
 * each, turn it on its side: a row for each answer.
 */
export function AnswersCompared({ slug, says, subject, answers, words, blockedReason, isEarlierShown, onToggleEarlier, onRule, onOpen, className }: {
  slug: string;
  says: string;
  /** What the answers are to. */
  subject: string;
  answers: readonly ComparedAnswer[];
  words: BandWords;
  /** Why nothing can be ruled now. */
  blockedReason: string | null;
  isEarlierShown: (part: string) => boolean;
  onToggleEarlier: (part: string) => void;
  onRule: (answer: OverviewAnswer) => void;
  onOpen: (slug: string) => void;
  className?: string;
}) {
  const t = useTranslations('organization');
  const titleId = useId();
  const { ref, width } = useWidth();
  const isAcross = answersFitAcross(answers.length, width);
  const shownNow = ['', ...answers.map((_, at) => String(at))].filter(isEarlierShown).join();
  const { hostRef, capture } = useSwapHeight(shownNow);
  const texts = answers.map(({ answer }) => words.answer(says, answer));
  const isLarge = isAcross && answersStandLarge(texts);

  const value = (at: number, look: string) => {
    const { answer } = answers[at];
    return answer.to ? (
      <button type="button" data-testid="organization-answer-value" onClick={() => onOpen(answer.to!)} className={cn(controlClass({ shape: 'link', size: 'lg', tone: 'strong' }), 'min-w-0 text-left underline-offset-4 hover:underline', look)}>{texts[at]}</button>
    ) : <span data-testid="organization-answer-value" className={cn('min-w-0 wrap-anywhere text-[color:var(--color-text-primary)]', look)}>{texts[at]}</span>;
  };
  const press = (at: number) => (
    <Button
      size="xs"
      variant="outline"
      data-testid="organization-settle"
      aria-label={words.list([texts[at], t('settle')])}
      waiting={blockedReason !== null}
      title={blockedReason ?? undefined}
      onClick={() => onRule(answers[at].answer)}
      className="flex-none"
    >
      {t('settle')}
    </Button>
  );
  const earlierPress = (part: string, count: number) => (
    <button
      type="button"
      data-testid="organization-earlier"
      aria-expanded={isEarlierShown(part)}
      onClick={() => {
        capture();
        onToggleEarlier(part);
      }}
      className={cn(MORE, 'tabular-nums')}
    >
      {isEarlierShown(part) ? t('start.showFewer') : t('compare.earlier', { count })}
    </button>
  );
  const said = (claim: OverviewClaim, at: number, day?: string) => (
    <Said claim={claim} wordings={[texts[at], answers[at].answer.answer]} words={words} day={day} />
  );

  const across = () => {
    const { rows, earlier } = claimRows(answers);
    const edge = (at: number, last: boolean) => (last ? EDGE : at < answers.length ? 'pr-5' : '');
    return (
      <>
        <div role="row" className={cn(ACROSS, LINE)}>
          <span role="columnheader" aria-label={t('compare.day')} />
          {answers.map((_, at) => (
            <div
              key={at}
              role="columnheader"
              data-testid="organization-answer"
              data-standing
              className={cn(CELL, 'flex gap-3 py-3', isLarge ? 'items-center justify-between' : 'flex-col items-start gap-2.5', edge(at, at === answers.length - 1))}
            >
              {value(at, isLarge ? 'text-display leading-display font-[var(--font-weight-emphasis)]' : 'text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-pretty')}
              {press(at)}
            </div>
          ))}
        </div>
        {earlier.size > 0 ? (
          <div role="row" className={LINE}>
            <div role="cell" className="flex min-h-10 items-center pl-[calc(9rem+1.5rem)] @max-[60rem]/bands:pl-[calc(7.5rem+1.5rem)]">{earlierPress('', earlier.size)}</div>
          </div>
        ) : null}
        {rows.filter((row) => !earlier.has(row) || isEarlierShown('')).map(({ claim, at }, index) => {
          const age = words.ageOf(claim.when);
          return (
            <div key={index} role="row" className={cn(ACROSS, LINE)}>
              <div role="rowheader" className="py-2.5 pr-2 pl-6">
                <span className="block text-body leading-body text-[color:var(--color-text-secondary)] tabular-nums">{words.day(claim.when)}</span>
                {age ? <span className="block text-label leading-body text-[color:var(--color-text-tertiary)] tabular-nums">{age}</span> : null}
              </div>
              {answers.map((_, column) => (
                <div key={column} role="cell" className={cn(CELL, 'py-2.5', edge(column, column === answers.length - 1))}>
                  {column === at ? said(claim, at) : null}
                </div>
              ))}
            </div>
          );
        })}
      </>
    );
  };

  const stacked = () => answers.map(({ claims }, at) => {
    const part = String(at);
    const newest = claims.at(-1);
    return (
      <div key={at} role="row" data-testid="organization-answer" data-standing className={cn('grid grid-cols-[min(12.5rem,26%)_minmax(0,1fr)_auto] @max-[30rem]/bands:grid-cols-[minmax(0,1fr)_auto] gap-x-6 py-3 pl-6', LINE, EDGE)}>
        <div role="rowheader" className="min-w-0">{value(at, 'text-title leading-title font-[var(--font-weight-emphasis)] text-pretty')}</div>
        <div role="cell" className="flex min-w-0 flex-col items-start gap-1.5 @max-[30rem]/bands:order-last @max-[30rem]/bands:col-span-2">
          {newest ? said(newest, at, words.day(newest.when)) : null}
          {claims.length > 1 ? earlierPress(part, claims.length - 1) : null}
          {isEarlierShown(part) ? claims.slice(0, -1).reverse().map((claim, index) => <Fragment key={index}>{said(claim, at, words.day(claim.when))}</Fragment>) : null}
        </div>
        <div role="cell">{press(at)}</div>
      </div>
    );
  });

  let table: ReactNode = null;
  if (width > 0) table = isAcross ? across() : stacked();
  return (
    <div
      ref={ref}
      data-testid="organization-compare"
      data-slug={slug}
      data-says={says}
      data-across={isAcross}
      style={{ '--answers': answers.length } as CSSProperties}
      className={cn('min-w-0 bg-[color:var(--color-canvas)] ring-1 ring-[color:var(--color-border-strong)] ring-inset', className)}
    >
      <div ref={hostRef} className="overflow-clip">
        <div className={cn('flex min-h-11 flex-wrap items-center gap-x-4 gap-y-0.5 py-3 pl-6 @max-[60rem]/bands:flex-col @max-[60rem]/bands:items-start', EDGE)}>
          <p id={titleId} tabIndex={-1} data-compare-title className="min-w-0 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-pretty text-[color:var(--color-text-primary)] outline-none">{t('compare.title', { subject, count: answers.length })}</p>
          <p role="status" className="min-w-0 text-body leading-body text-pretty text-[color:var(--color-text-secondary)]">{blockedReason ?? t('compare.effect')}</p>
        </div>
        <div role="table" aria-labelledby={titleId}>{table}</div>
      </div>
    </div>
  );
}

/** One claim under its answer: who or what it is from, then the quote with the answer in it marked. */
function Said({ claim, wordings, words, day }: { claim: OverviewClaim; wordings: readonly string[]; words: BandWords; day?: string }) {
  const t = useTranslations('organization');
  const marked = answerInQuote(claim.quote, wordings);
  return (
    <div data-testid="organization-claim" data-basis={claim.basis} className="min-w-0">
      <div className="flex min-w-0 flex-wrap items-center gap-x-2 text-label leading-body text-[color:var(--color-text-tertiary)]">
        <BasisMark basis={claim.basis} />
        <span data-testid={claim.by ? 'organization-claim-speaker' : undefined} className="text-[color:var(--color-text-secondary)]">{claim.by ? words.speaker(claim.by) : t(claim.basis)}</span>
        {day ? <span data-testid="organization-claim-when" className="tabular-nums">{day}</span> : null}
        <ClaimSource claim={claim} look="quiet" />
      </div>
      <p data-testid="organization-claim-quote" className="mt-0.5 text-body-lg leading-body-lg text-pretty break-keep wrap-anywhere text-[color:var(--color-text-secondary)]">
        “{marked ? <>{marked[0]}<strong className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{marked[1]}</strong>{marked[2]}</> : claim.quote}”
      </p>
    </div>
  );
}
