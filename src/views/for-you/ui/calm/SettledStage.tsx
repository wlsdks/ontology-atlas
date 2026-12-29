import { useCallback, useMemo, useRef } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import type { SettledAnswer } from '@/shared/contract/vault';
import type { DocumentAnswerMarks } from '@/widgets/docs-vault';

import { settledDay } from '../../model/settled-day';
import { DocumentBehind } from '../DocumentBehind';
import { StageItem } from '../stage-parts';

const nameOf = ({ name, slug }: SettledAnswer): string => name ?? slug.split('/').at(-1)!;

/** The answers of `slug`, each with the day it was given, for its text. */
function useMarks(settled: readonly SettledAnswer[], slug: string): DocumentAnswerMarks {
  const t = useTranslations('forYou');
  const format = useFormatter();
  const days = JSON.stringify(settled.filter((answer) => answer.slug === slug).map(({ stamp }) => [stamp, t('settled.on', { date: settledDay(format, stamp) })]));
  return useMemo(() => ({ settled: new Map(JSON.parse(days) as [string, string][]) }), [days]);
}

/** A settled answer where it stands in its document, then the next document something was settled in. */
export function SettledStage({ answer, settled }: { answer: SettledAnswer; settled: readonly SettledAnswer[] }) {
  const t = useTranslations('forYou');
  const at = settled.indexOf(answer);
  const next = [...settled.slice(at + 1), ...settled.slice(0, Math.max(at, 0))].find(({ slug }) => slug !== answer.slug) ?? null;
  const seat = useRef<HTMLDivElement>(null);
  const show = useCallback(() => {
    const opening = answer.text.replace(/[`*_]/g, '').slice(0, 24);
    const stands = [...(seat.current?.querySelectorAll('[data-testid="settled-answer"]') ?? [])].find((block) => block.textContent.replace(/[`*_]/g, '').replace(/\s+/g, ' ').includes(opening));
    stands?.scrollIntoView({ block: 'nearest' });
  }, [answer.text]);
  return (
    <div ref={seat} className="flex h-full min-h-0 flex-col">
      <StageItem
        isDocument
        testId="for-you-settled"
        behind={
          <>
            <DocumentBehind slug={answer.slug} name={nameOf(answer)} label={t('about.settled')} answers={useMarks(settled, answer.slug)} onPainted={show} />
            {next ? <NextSettled answer={next} settled={settled} /> : null}
          </>
        }
      />
    </div>
  );
}

function NextSettled({ answer, settled }: { answer: SettledAnswer; settled: readonly SettledAnswer[] }) {
  const t = useTranslations('forYou');
  return (
    <div data-testid="for-you-settled-next" className="mt-8 border-t border-[color:var(--color-divider)] pt-5">
      <DocumentBehind slug={answer.slug} name={nameOf(answer)} label={t('about.settled')} answers={useMarks(settled, answer.slug)} />
    </div>
  );
}
