import { memo } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { Line } from '@/shared/contract/work-changes';
import { cn } from '@/shared/lib/cn';
import { CodeLineText } from '@/shared/ui/authored-text/code-line-text';
import { RowButton } from '@/shared/ui';

import { numberOf, wrapIndentOf, type Block, type LineRange } from '../../../model/work/file-lines';
import { ADDED_CLASS, REMOVED_CLASS } from '../Lines';
import { FOCUS_CLASS } from '../work-classes';

/** One letter of the terminal's face is 1ch: numbers, a gap, the sign, two gaps, the text. */
const COLUMNS = ['grid-cols-[3ch_1ch_minmax(0,1fr)]', 'grid-cols-[4ch_1ch_minmax(0,1fr)]', 'grid-cols-[5ch_1ch_minmax(0,1fr)]'] as const;
const columnsOf = (highest: number) => COLUMNS[highest >= 10_000 ? 2 : highest >= 1_000 ? 1 : 0];

const SIGN = { same: '', added: '+', removed: '−' } as const;
const GROUND = { same: '', added: 'bg-[color:var(--color-success-a12)]', removed: 'bg-[color:var(--color-danger-a12)]' } as const;
const INK = { same: 'text-[color:var(--color-text-tertiary)]', added: 'text-[color:var(--color-text-primary)]', removed: 'text-[color:var(--color-text-secondary)]' } as const;
const FOLD_CLASS = 'flex h-9 w-full items-center gap-2.75 pl-11.5 pr-4.5 font-sans text-label leading-label text-[color:var(--color-text-tertiary)]';

const LineRow = memo(function LineRow({ line, columns, isWhole }: { line: Line; columns: string; isWhole: boolean }) {
  const t = useTranslations('workStatus.startWork.file');
  const { change, text, cut } = line;
  const wrapIndent = wrapIndentOf(text);
  return (
    <div data-line={numberOf(line)} data-change={change} className={cn('grid min-h-4.5 gap-x-[1ch] px-4.5', columns, isWhole ? '' : GROUND[change])}>
      <span className="select-none text-right text-[color:var(--color-text-tertiary)]">{numberOf(line)}</span>
      <span aria-hidden className={cn('select-none', change === 'added' && ADDED_CLASS, change === 'removed' && REMOVED_CLASS)}>{SIGN[change]}</span>
      <span className={cn('whitespace-pre-wrap pl-[1ch] break-keep wrap-anywhere', INK[change])}>
        {change === 'same' ? null : <span className="sr-only select-none">{t(change)} </span>}
        <span className="block" style={{ paddingLeft: `${wrapIndent}ch`, textIndent: `-${wrapIndent}ch` }}><CodeLineText line={text} /></span>
        {cut === null ? null : <span className="block select-none whitespace-normal font-sans text-label leading-code text-[color:var(--color-text-tertiary)]">{t('restOfLine', { count: cut })}</span>}
      </span>
    </div>
  );
});

/** The lines of a file, from the old and the new one together. `isWhole`: every line is new, or gone, so no colour says so. */
export const FileLines = memo(function FileLines({ blocks, isWhole, onOpenFold }: { blocks: readonly Block[]; isWhole: boolean; onOpenFold: (range: LineRange) => void }) {
  const t = useTranslations('workStatus.startWork.file');
  const highest = blocks.reduce((most, block) => Math.max(most, block.is === 'line' ? numberOf(block.line) : block.is === 'fold' ? block.to : 0), 0);
  const columns = columnsOf(highest);
  return blocks.map((block, index) => {
    if (block.is === 'line') return <LineRow key={`${block.line.before ?? ''}:${block.line.after ?? ''}`} line={block.line} columns={columns} isWhole={isWhole} />;
    if (block.is === 'gap') return <p key={`gap-${index}`} data-testid="work-file-gap" className={cn(FOLD_CLASS, 'pl-16.75')}>{t('fold', { count: block.count })}</p>;
    return (
      <RowButton key={`fold-${block.from}`} data-testid="work-file-fold" data-line={block.from} hoverInk="strong" onClick={() => onOpenFold(block)} className={cn(FOLD_CLASS, 'min-h-0 select-none rounded-none py-0 hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        <ChevronRight size={10} strokeWidth={3} aria-hidden className="flex-none" />
        {t('fold', { count: block.lines.length })}
      </RowButton>
    );
  });
});
