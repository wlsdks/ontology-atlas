import { Fragment, useMemo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { useAgeWords } from '@/widgets/work-monitor';

import { lineOfWork, type LineOfWork as Line, TOOK_GAP, type Mark, type WorkDone } from '../../../model/talk/line-of-work';
import { FOCUS_CLASS } from '../work-classes';
import { signOf, StopSign } from './StopSign';
import { useRealWidths } from './use-real-widths';
import { useWorkWords } from './use-work-words';

const MARK_CLASS = {
  // eslint-disable-next-line no-restricted-syntax -- 4 px wide, so the smallest radius of the ramp would make a pill of it
  edit: 'top-0.5 h-3 rounded-[2px] bg-[color:var(--color-text-tertiary)]',
  asked: 'top-[3px] h-2.5',
  stop: 'top-0 grid h-4 place-items-center rounded-micro bg-[color:color-mix(in_srgb,var(--color-text-tertiary)_26%,var(--color-elevated))]',
} as const;

function MarkShape({ mark }: { mark: Mark }) {
  const sign = mark.is === 'stop' ? signOf(mark.stop) : null;
  return (
    <span data-mark={mark.is} style={{ left: mark.left, width: mark.width }} className={cn('absolute', MARK_CLASS[mark.is])}>
      {sign ? <StopSign sign={sign} /> : null}
      {mark.is === 'asked' ? (
        // The line of time stops here: how long the person was away is not told.
        <span className="flex h-full items-center bg-[color:var(--color-elevated)]">
          <span className="size-2.5 flex-none rounded-full border-2 border-[color:var(--color-text-secondary)]" />
          <span className="h-0 min-w-0 flex-1 border-t border-dashed border-[color:var(--color-text-tertiary)]" />
        </span>
      ) : null}
    </span>
  );
}

/** One line of what was done in a turn, in time or in words, and behind it how long the turn took. */
function Figure({ line, took, wordsOf }: { line: Exclude<Line, { form: 'nothing' }>; took: string | null; wordsOf: ReturnType<typeof useWorkWords> }) {
  const inkOf = (is: string) => (is === 'waits' ? 'text-[color:var(--color-status-warning)]' : undefined);
  if (line.form === 'words') {
    return (
      <span className="flex h-5 items-center gap-1.5 overflow-hidden">
        {line.shown.map((part, at) => (
          <Fragment key={`${part.is} ${at}`}>
            {at > 0 ? <ChevronRight size={11} className="flex-none stroke-[color:var(--color-text-quaternary)]" /> : null}
            <span className={cn('truncate', inkOf(part.is))}>{wordsOf(part)}</span>
          </Fragment>
        ))}
        {took === null ? null : <span data-testid="talk-took" className="ml-1.5 flex-none">{took}</span>}
      </span>
    );
  }
  return (
    <span className="relative block h-10">
      <span style={{ width: line.length }} className="absolute left-0 top-[7.5px] h-px bg-[color:var(--color-border-strong)]" />
      {line.marks.map((mark) => <MarkShape key={`${mark.is} ${mark.left}`} mark={mark} />)}
      {line.waitsAt === null ? null : <span data-mark="waits" style={{ left: line.waitsAt }} className="absolute top-0.5 size-3 rounded-full border-[2.5px] border-[color:var(--color-status-warning)]" />}
      {took === null ? null : <span data-testid="talk-took" style={{ left: line.endsAt + TOOK_GAP }} className="absolute -top-0.5 whitespace-nowrap">{took}</span>}
      {line.labels.map(({ part, left }) => <span key={`${part.is} ${part.at} ${left}`} data-label={part.is} style={{ left }} className={cn('absolute top-5 whitespace-nowrap', inkOf(part.is))}>{wordsOf(part)}</span>)}
    </span>
  );
}

/** What was done in a turn, in one line that opens to all of it. `listId`: what it opens; without one there is nothing behind it. */
export function LineOfWork({ work, tookMs, listId, isOpen, onPress }: { work: WorkDone; /** Once its turn is over. */ tookMs: number | null; listId: string | null; isOpen: boolean; onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const ageWords = useAgeWords();
  const wordsOf = useWorkWords();
  // Every part with no regard to room, for what is heard of the line and what is measured.
  const parts = useMemo(() => {
    const line = lineOfWork(work, { widthOf: () => 0 });
    return line.form === 'nothing' ? [] : line.parts;
  }, [work]);
  const took = tookMs === null || tookMs < 1000 ? null : t('took', { duration: ageWords(stepAgeOf(0, tookMs, 'active').text) });
  const words = [...parts.map(wordsOf), ...(took === null ? [] : [took])];
  const { wide, words: widths, figureRef, rulerRef } = useRealWidths(words);
  const widthOf = new Map(words.map((word, at) => [word, widths[at] ?? 0]));
  const line = lineOfWork(work, { wide, tookWidth: took === null ? 0 : (widthOf.get(took) ?? 0), widthOf: (part) => widthOf.get(wordsOf(part)) ?? 0 });
  if (line.form === 'nothing') return null;
  const heard = `${t('line.label')}: ${words.join(', ')}`;
  const drawn = (
    <>
      <span ref={figureRef} aria-hidden className="relative block min-w-0 flex-1">
        <Figure line={line} took={took} wordsOf={wordsOf} />
        <span className="absolute left-0 top-0 h-0 w-full overflow-hidden">
          <span ref={rulerRef} className="invisible flex w-max flex-col items-start">{words.map((word, at) => <span key={`${word} ${at}`} data-words={word} className="whitespace-nowrap before:content-[attr(data-words)]" />)}</span>
        </span>
      </span>
      {listId === null ? null : <ChevronRight aria-hidden size={14} className={cn('flex-none text-[color:var(--color-text-tertiary)] transition-[rotate] duration-[var(--motion-settle)] ease-[var(--motion-ease)] motion-reduce:transition-none', line.form === 'line' ? 'mt-px' : 'mt-[3px]', isOpen && 'rotate-90')} />}
    </>
  );
  const shape = '-mx-4 flex w-[calc(100%+2rem)] items-start gap-3 rounded-panel px-4 py-2 text-left text-body leading-body text-[color:var(--color-text-tertiary)]';
  if (listId === null) return <div data-testid="talk-line" data-form={line.form} role="img" aria-label={heard} className={shape}>{drawn}</div>;
  return (
    <button type="button" data-testid="talk-line" data-form={line.form} aria-expanded={isOpen} aria-controls={listId} aria-label={heard} onClick={onPress} className={cn(shape, 'transition-colors hover:bg-[color:var(--color-overlay-1)]', FOCUS_CLASS)}>{drawn}</button>
  );
}
