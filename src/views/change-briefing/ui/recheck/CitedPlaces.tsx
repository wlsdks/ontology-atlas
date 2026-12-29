import { useMemo, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';
import { ChevronRight } from 'lucide-react';
import type { CitedPlace } from '@/shared/contract/document-recheck';
import { cn } from '@/shared/lib/cn';
import { RowButton } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { pairedLines, unfolded, type PairedRow, type SideLine } from '../../model/paired-lines';
import { CODE_LINE, EVIDENCE_GUTTER, PART, PART_HEAD } from './code-question-layout';
import { shortDate } from './recheck-copy';

const PATH = 'min-w-0 truncate font-mono text-label';
const CODE = 'font-mono text-label leading-body';
/** Room for the code before and the code now beside each other. */
const PAIR = 'grid grid-cols-1 @min-[90rem]/code:grid-cols-2';
const ONLY_PAIRED = '@max-[90rem]/code:hidden';
const NOW_SIDE = '@min-[90rem]/code:border-l @min-[90rem]/code:border-[color:var(--color-divider)]';

export const isPlaceUnchanged = (place: CitedPlace) => !place.refused && place.pathNow !== null && place.changed + place.added === 0;

export function OpenMark({ isOpen }: { isOpen: boolean }) {
  return <ChevronRight size={ICON_SIZE.md} aria-hidden className={cn('flex-none text-[color:var(--color-text-secondary)] transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isOpen && 'rotate-90')} />;
}

/** Cited lines nobody touched: what the description still stands on, folded to the one line that says so. */
export function UnchangedPlace({ place }: { place: CitedPlace }) {
  const t = useTranslations('changeBriefing.review');
  const [isOpen, setIsOpen] = useState(false);
  const lines = useMemo(() => (place.patch === null ? [] : unfolded(pairedLines(place.patch)).flatMap((row) => (row.kind === 'fold' || row.now === null ? [] : [row.now]))), [place.patch]);
  if (place.patch === null) return <PlaceNote path={citedAs(place)}>{t('placeSame')}</PlaceNote>;
  const where = `${place.pathNow}:${lines[0]?.number}–${lines.at(-1)?.number}`;
  return <div data-testid="review-place-kept" className={PART}>
    <RowButton size="sm" hoverInk="strong" hoverSurface="lift" aria-expanded={isOpen} className={cn(PART_HEAD, 'gap-2.5 text-body')} onClick={() => setIsOpen(!isOpen)}>
      <OpenMark isOpen={isOpen} />
      <span className="flex-none text-[color:var(--color-text-primary)]">{t('placeKept', { count: place.end - place.start + 1 })}</span>
      <span className={cn(PATH, 'text-[color:var(--color-text-tertiary)]')} title={where}>{where}</span>
    </RowButton>
    {isOpen ? <div className={cn(CODE, 'pb-2')}>{lines.map((line) => <Side key={line.number} line={line} tone="kept" />)}</div> : null}
  </div>;
}

const citedAs = ({ path, start, end }: CitedPlace) => `${path}:${start}–${end}`;

/** Cited lines that changed: what they were over what they are, or beside it where both fit. */
export function ChangedPlace({ place, comparedAt }: { place: CitedPlace; comparedAt: string | null }) {
  const t = useTranslations('changeBriefing.review');
  const briefing = useTranslations('changeBriefing');
  const locale = useLocale();
  const [isOpen, setIsOpen] = useState(true);
  const rows = useMemo(() => (place.patch === null ? [] : pairedLines(place.patch)), [place.patch]);
  const where = citedAs(place);
  if (place.refused) return <PlaceNote path={where}>{briefing('patchWithheld')}</PlaceNote>;
  if (place.patch === null) return <PlaceNote path={where}>{briefing('lastWork.linesUnread')}</PlaceNote>;
  const isEmptyNow = rows.every((row) => row.kind !== 'fold' && row.now === null);
  const ending = place.pathNow === null ? t('codeGone') : isEmptyNow ? t('codeLeft') : null;
  const moved = place.pathNow === null || place.pathNow === place.path ? null : t('askMoved', { path: place.pathNow });
  return <div data-testid="review-place" className={PART}>
    <RowButton size="sm" hoverSurface="lift" aria-expanded={isOpen} className={cn(PART_HEAD, 'gap-2.5 text-body')} onClick={() => setIsOpen(!isOpen)}>
      <OpenMark isOpen={isOpen} />
      <span className={cn(PATH, 'text-[color:var(--color-text-primary)]')} title={where}>{where}</span>
      {moved === null ? null : <span className="min-w-0 flex-1 truncate text-label text-[color:var(--color-text-tertiary)]" title={moved}>{moved}</span>}
    </RowButton>
    {isOpen ? <>
      <div className={cn(PAIR, ONLY_PAIRED, 'text-label text-[color:var(--color-text-tertiary)]')}>
        <p className={cn(EVIDENCE_GUTTER, 'pb-1.5')}>{comparedAt === null ? t('codeThen') : t('codeOf', { date: shortDate(locale, new Date(comparedAt)) })}</p>
        <p className={cn(EVIDENCE_GUTTER, 'pb-1.5', NOW_SIDE)}>{ending ?? t('codeNow')}</p>
      </div>
      {ending === null ? null : <p className={cn(EVIDENCE_GUTTER, 'pb-2.5 text-body text-[color:var(--color-text-secondary)] @min-[90rem]/code:hidden')}>{ending}</p>}
      <div className={CODE}><PairedLines rows={rows} /></div>
    </> : null}
  </div>;
}

export function PlaceNote({ path, children }: { path: string; children: ReactNode }) {
  return <p data-testid="review-place-note" className={cn(PART, EVIDENCE_GUTTER, 'py-3 text-body text-[color:var(--color-text-secondary)]')}>
    <span className="font-mono text-label text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{path}</span> · {children}
  </p>;
}

type LineRow = Exclude<PairedRow, { kind: 'fold' }>;
type Block = { kind: 'changed'; rows: LineRow[] } | { kind: 'same'; row: LineRow } | { kind: 'fold'; rows: readonly PairedRow[] };

/** Changed rows that follow each other are one block, so all that left stands over all that came. O(rows). */
function blocksOf(rows: readonly PairedRow[]): Block[] {
  const blocks: Block[] = [];
  for (const row of rows) {
    const last = blocks.at(-1);
    if (row.kind === 'fold') blocks.push(row);
    else if (row.kind === 'same') blocks.push({ kind: 'same', row });
    else if (last?.kind === 'changed') last.rows.push(row);
    else blocks.push({ kind: 'changed', rows: [row] });
  }
  return blocks;
}

function PairedLines({ rows }: { rows: readonly PairedRow[] }) {
  const blocks = useMemo(() => blocksOf(rows), [rows]);
  return blocks.map((block, at) => {
    if (block.kind === 'fold') return <Fold key={at} rows={block.rows} />;
    if (block.kind === 'same') return <div key={at} data-line="same" className={PAIR}>
      <Side line={block.row.before} tone="same" className={ONLY_PAIRED} />
      <Side line={block.row.now} tone="same" className={NOW_SIDE} />
    </div>;
    return <div key={at} data-line="changed" className={PAIR}>
      {block.rows.flatMap(({ before, now }, line) => [
        <Side key={`${line}-before`} line={before} tone="removed" />,
        <Side key={`${line}-now`} line={now} tone="added" className={cn('order-1 @min-[90rem]/code:order-none', NOW_SIDE)} />,
      ])}
    </div>;
  });
}

function Fold({ rows }: { rows: readonly PairedRow[] }) {
  const t = useTranslations('changeBriefing.review');
  const [isOpen, setIsOpen] = useState(false);
  return isOpen ? <PairedLines rows={rows} />
    : <RowButton size="sm" data-testid="review-fold" hoverInk="strong" hoverSurface="lift" className="min-h-7 rounded-none bg-[color:var(--color-overlay-1)] pl-[3.625rem] font-sans text-label" onClick={() => setIsOpen(true)}>{t('unfold', { count: rows.length })}</RowButton>;
}

const TONES = {
  kept: { line: 'text-[color:var(--color-text-secondary)]', word: '', sign: '' },
  same: { line: 'text-[color:var(--color-text-tertiary)]', word: '', sign: '' },
  removed: { line: 'bg-[color:var(--color-danger-a12)] text-[color:var(--color-text-primary)]', word: 'bg-[color:var(--color-danger-a32)]', sign: '-' },
  added: { line: 'bg-[color:var(--color-success-a12)] text-[color:var(--color-text-primary)]', word: 'bg-[color:var(--color-success-a35)]', sign: '+' },
} as const;

function Side({ line, tone, className }: { line: SideLine | null; tone: keyof typeof TONES; className?: string }) {
  if (line === null) return <div className={cn(className, ONLY_PAIRED)} />;
  const colors = TONES[tone];
  return <div data-side={tone} className={cn(CODE_LINE, colors.line, className)}>
    <span aria-hidden className="select-none pr-2.5 text-right text-[color:var(--color-text-tertiary)]">{line.number}</span>
    <span className="select-none">{colors.sign}</span>
    <span className="whitespace-pre-wrap pr-4 [overflow-wrap:anywhere] [tab-size:2]">{line.runs.map(({ text, isChanged }, at) => (isChanged ? <mark key={at} className={cn('text-inherit', colors.word)}>{text}</mark> : <span key={at}>{text}</span>))}</span>
  </div>;
}
