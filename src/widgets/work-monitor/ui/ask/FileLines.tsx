import { memo, type ReactNode } from 'react';
import { ChevronDown, ChevronRight, MessageSquarePlus } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { Line } from '@/shared/contract/work-changes';
import { cn } from '@/shared/lib/cn';
import { CodeLineText } from '@/shared/ui/authored-text/code-line-text';
import { RowButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { numberOf, wrapIndentOf, type Block, type LineRange } from '../../model/ask/file-lines';

import { ADDED_CLASS, FOCUS_CLASS, REMOVED_CLASS } from './ask-classes';

/** One letter of the terminal's face is 1ch: numbers, a gap, the sign, two gaps, the text. */
const COLUMNS = ['grid-cols-[3ch_1ch_minmax(0,1fr)]', 'grid-cols-[4ch_1ch_minmax(0,1fr)]', 'grid-cols-[5ch_1ch_minmax(0,1fr)]'] as const;
const columnsOf = (highest: number) => COLUMNS[highest >= 10_000 ? 2 : highest >= 1_000 ? 1 : 0];

const SIGN = { same: '', added: '+', removed: '−' } as const;
const GROUND = { same: '', added: 'bg-[color:var(--color-success-a12)]', removed: 'bg-[color:var(--color-danger-a12)]' } as const;
const INK = { same: 'text-[color:var(--color-text-tertiary)]', added: 'text-[color:var(--color-text-primary)]', removed: 'text-[color:var(--color-text-secondary)]' } as const;
const FOLD_CLASS = 'flex h-[var(--line-fold,2.25rem)] w-full items-center gap-2.75 pl-[calc(var(--line-pad,1.125rem)+1.75rem)] pr-[var(--line-pad,1.125rem)] font-sans text-label leading-label';
const FOLD_INK = 'text-[color:var(--color-text-tertiary)]';

/** A line a note could go on next; `last` of several wears the mark that says so. */
export type Lit = 'within' | 'last';
/** Where a line stands among those one note is about. */
export type Noted = 'alone' | 'first' | 'within' | 'last';

/** What a file's lines carry where notes can be written on them, each by the line's `rowIdOf`. */
export interface NotesOnLines {
  lit: ReadonlyMap<string, Lit>;
  noted: ReadonlyMap<string, Noted>;
  /** What stands below a line: its notes, or the field that writes one. */
  under: ReadonlyMap<string, ReactNode>;
}

const rowIdOf = ({ before, after }: Line) => `${before ?? ''}:${after ?? ''}`;
const TAKES_NOTES = "relative isolate cursor-default before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:bg-[color:var(--color-overlay-3)] before:opacity-0 before:transition-opacity before:duration-[var(--motion-fast)] before:content-['']";
const RANGE_LINE = "after:absolute after:inset-y-0 after:left-2 after:w-0.5 after:bg-[color:var(--color-text-tertiary)] after:content-['']";

const LineRow = memo(function LineRow({ line, columns, isWhole, takesNotes, lit, noted }: { line: Line; columns: string; isWhole: boolean; takesNotes: boolean; lit?: Lit; noted?: Noted }) {
  const t = useTranslations('workStatus.startWork.file');
  const { change, text, cut } = line;
  const wrapIndent = wrapIndentOf(text);
  return (
    <div data-line={numberOf(line)} data-change={change} data-row={takesNotes ? rowIdOf(line) : undefined} data-lit={lit} data-noted={noted} className={cn('grid min-h-4.5 gap-x-[1ch] px-[var(--line-pad,1.125rem)]', columns, isWhole ? '' : GROUND[change], takesNotes && TAKES_NOTES, lit && 'before:opacity-100', noted && noted !== 'alone' && RANGE_LINE, noted === 'first' && 'after:top-0.75', noted === 'last' && 'after:bottom-0.75')}>
      <span data-number={takesNotes ? '' : undefined} className={cn('select-none text-right', lit || noted ? 'text-[color:var(--color-text-primary)]' : 'text-[color:var(--color-text-tertiary)]')}>{numberOf(line)}{lit === 'last' && !noted ? <MessageSquarePlus aria-hidden size={ICON_SIZE.sm} className="absolute left-0.75 top-1" /> : null}</span>
      <span aria-hidden className={cn('select-none', change === 'added' && ADDED_CLASS, change === 'removed' && REMOVED_CLASS)}>{SIGN[change]}</span>
      <span className={cn('whitespace-pre-wrap pl-[1ch] break-keep wrap-anywhere', INK[change])}>
        {change === 'same' ? null : <span className="sr-only select-none">{t(change)} </span>}
        <span className="block" style={{ paddingLeft: `${wrapIndent}ch`, textIndent: `-${wrapIndent}ch` }}><CodeLineText line={text} /></span>
        {cut === null ? null : <span className="block select-none whitespace-normal font-sans text-label leading-code text-[color:var(--color-text-tertiary)]">{t('restOfLine', { count: cut })}</span>}
      </span>
    </div>
  );
});

/** The lines of a file, from the old and the new one together, `--line-pad` from both edges. `isWhole`: every line is new, or gone, so no colour says so. `notes`: notes can be written on its lines. */
export const FileLines = memo(function FileLines({ blocks, isWhole, notes, onOpenFold, onTurnGone }: { blocks: readonly Block[]; isWhole: boolean; notes?: NotesOnLines; onOpenFold: (range: LineRange) => void; onTurnGone?: (range: LineRange) => void }) {
  const t = useTranslations('workStatus.startWork.file');
  const highest = blocks.reduce((most, block) => Math.max(most, block.is === 'line' ? numberOf(block.line) : block.is === 'fold' || block.is === 'gone' ? block.to : 0), 0);
  const columns = columnsOf(highest);
  return blocks.flatMap((block, index) => {
    if (block.is === 'line') {
      const id = rowIdOf(block.line);
      const row = <LineRow key={id} line={block.line} columns={columns} isWhole={isWhole} takesNotes={notes !== undefined} lit={notes?.lit.get(id)} noted={notes?.noted.get(id)} />;
      const under = notes?.under.get(id);
      return under ? [row, <div key={`under-${id}`} className={cn('grid select-none gap-x-[1ch] px-[var(--line-pad,1.125rem)] pb-2.5 pt-1', columns)}><div className="col-start-3 min-w-0 pl-[1ch] font-sans text-body leading-body">{under}</div></div>] : row;
    }
    if (block.is === 'gap') return <p key={`gap-${index}`} data-testid="work-file-gap" className={cn(FOLD_CLASS, FOLD_INK, 'pl-[calc(var(--line-pad,1.125rem)+3.0625rem)]')}>{t('fold', { count: block.count })}</p>;
    if (block.is === 'gone') {
      const GoneChevron = block.isOpen ? ChevronDown : ChevronRight;
      return (
        <RowButton key={`gone-${block.from}`} data-testid="work-file-gone-fold" aria-expanded={block.isOpen} hoverInk="strong" onClick={() => onTurnGone?.(block)} className={cn(FOLD_CLASS, GROUND.removed, 'min-h-0 select-none rounded-none py-0 text-body leading-body text-[color:var(--color-text-secondary)]', FOCUS_CLASS)}>
          <GoneChevron size={10} strokeWidth={3} aria-hidden className="flex-none" />
          {t(block.isOpen ? 'unfoldedGone' : 'foldGone', { count: block.count })}
        </RowButton>
      );
    }
    return (
      <RowButton key={`fold-${block.from}`} data-testid="work-file-fold" data-line={block.from} hoverInk="strong" onClick={() => onOpenFold(block)} className={cn(FOLD_CLASS, FOLD_INK, 'min-h-0 select-none rounded-none py-0 hover:bg-[color:var(--color-overlay-2)]', FOCUS_CLASS)}>
        <ChevronRight size={10} strokeWidth={3} aria-hidden className="flex-none" />
        {t('fold', { count: block.lines.length })}
      </RowButton>
    );
  });
});
