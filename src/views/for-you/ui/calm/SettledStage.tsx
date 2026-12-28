import { useCallback, useMemo, useRef } from 'react';
import { useFormatter, useTranslations } from 'use-intl';

import { OPENED_FROM_NEEDS_YOU } from '@/entities/docs-vault';
import type { SettledAnswer } from '@/shared/lib/vault-folder/native-vault/tauri-document-answers';
import { AskedDocument, useAskedDocument, type DocumentAnswerMarks } from '@/widgets/docs-vault';

import { settledDay } from '../../model/settled-day';
import { AskedSheet } from '../AskedSheet';

/** The answers of `slug`, each with the day it was given, for its text. */
function useMarks(settled: readonly SettledAnswer[], slug: string | null): DocumentAnswerMarks {
  const t = useTranslations('forYou');
  const format = useFormatter();
  const days = JSON.stringify(settled.filter((answer) => answer.slug === slug).map(({ stamp }) => [stamp, t('settled.on', { date: settledDay(format, stamp) })]));
  return useMemo(() => ({ settled: new Map(JSON.parse(days) as [string, string][]) }), [days]);
}

/** A settled answer where it stands in its document, then the next document something was settled in. */
export function SettledStage({ answer, settled }: { answer: SettledAnswer; settled: readonly SettledAnswer[] }) {
  const at = settled.indexOf(answer);
  const next = [...settled.slice(at + 1), ...settled.slice(0, Math.max(at, 0))].find(({ slug }) => slug !== answer.slug) ?? null;
  const seat = useRef<HTMLDivElement>(null);
  const show = useCallback(() => {
    const opening = answer.text.replace(/[`*_]/g, '').slice(0, 24);
    const stands = [...(seat.current?.querySelectorAll('[data-testid="settled-answer"]') ?? [])].find((block) => block.textContent.replace(/\s+/g, ' ').includes(opening));
    stands?.scrollIntoView({ block: 'nearest' });
  }, [answer.text]);
  return (
    <div ref={seat} className="flex h-full min-h-0 flex-col">
      <AskedSheet isAnswered testId="for-you-settled" slug={answer.slug} name={answer.name ?? answer.slug.split('/').at(-1)!} asks={answer.text} answers={useMarks(settled, answer.slug)} onPainted={show} below={next ? <NextSettled answer={next} settled={settled} /> : null} />
    </div>
  );
}

function NextSettled({ answer: { slug }, settled }: { answer: SettledAnswer; settled: readonly SettledAnswer[] }) {
  const doc = useAskedDocument(slug);
  const marks = useMarks(settled, slug);
  if (doc === null) return null;
  return (
    <div data-testid="for-you-settled-next">
      <div className="mx-[var(--measure-doc-gutter)] mt-2 border-t border-[color:var(--color-divider)]" />
      <AskedDocument doc={doc} via={OPENED_FROM_NEEDS_YOU} answers={marks} />
    </div>
  );
}
