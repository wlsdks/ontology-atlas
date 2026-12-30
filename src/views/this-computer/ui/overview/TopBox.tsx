import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { writeLoadRead } from '@/shared/lib/preferences/work-status-preferences';
import { Button } from '@/shared/ui';
import { diskFiguresOf, diskNow, FREE_INK, sessionColour, type DiskRun, type Facts } from '@/widgets/work-monitor';

import { sessionGroupsOf } from '../../model/glance';
import { textWidth } from '../../model/lane-words';
import { barPartsOf, splitOf, type BarPart, type Measure } from '../../model/split';
import { LABEL, Plate, QUIET } from '../frame/Box';

const HEIGHT = 192;
const BAR = 26;
const FIRST_AT = 27;
const LAST_AT = 151;
const TRACK = { full: 336, folded: 162 };
const WORD_PX = 11.5;
const WORD_PAD = 6;
const SEAM = 2;
const EMPHASIS = 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const FIGURE = 'text-body-lg leading-body-lg text-[color:var(--color-text-tertiary)]';
const PART_CLASS = 'absolute inset-0 transition-[clip-path,opacity] duration-(--motion-slow) ease-(--motion-ease) motion-reduce:transition-none';

const INK: Record<BarPart['is'], string> = {
  sessions: 'color-mix(in srgb, var(--work-session-more) 78%, var(--color-canvas))',
  elsewhere: 'var(--work-unheld)',
  programs: 'var(--work-unheld-body)',
  system: 'var(--work-part-unheld)',
  unnamed: 'var(--work-part-unheld)',
};

const cutTo = (track: number, from: number, width: number) => `inset(0 ${Math.max(0, track - from - width)}px 0 ${from}px round var(--radius-micro))`;

/** One thing this computer has: its name, how much of it is taken, and the figure. */
function Bar({ index, id, name, track, figure, isStale = false, children }: { index: number; id: string; name: string; track: number; figure: ReactNode; isStale?: boolean; children?: ReactNode }) {
  return (
    <section data-testid={`computer-bar-${id}`} aria-label={name} className="absolute left-4 flex items-center whitespace-nowrap" style={{ top: FIRST_AT + (index * (LAST_AT - FIRST_AT)) / 3 - BAR / 2, height: BAR }}>
      <h2 className={cn(LABEL, 'w-15')}>{name}</h2>
      <div className={cn('relative h-full flex-none overflow-hidden rounded-micro bg-[color:var(--color-canvas)]', isStale && 'opacity-(--opacity-stale)')} style={{ width: track }}>{children}</div>
      <span data-testid="computer-bar-figure" className={cn('ml-4', FIGURE, isStale && 'opacity-(--opacity-stale)')}>{figure}</span>
    </section>
  );
}

const bold = (words: ReactNode) => <b className={EMPHASIS}>{words}</b>;

function Parts({ parts, track, chosen, lit }: { parts: readonly BarPart[]; track: number; chosen: string | null; lit: string | null }) {
  const t = useTranslations('workStatus.resources');
  const own = useTranslations('thisComputer');
  const isAlone = parts.filter(({ session }) => session !== null).length < 2;
  const wordOf = ({ session, is }: BarPart) => {
    if (session) return isAlone ? own('sessions') : own('glance.numbered', { number: session.number });
    return is === 'sessions' ? own('sessions') : is === 'elsewhere' ? own('bar.elsewhere') : is === 'programs' ? t('programs') : is === 'system' ? t('macos') : null;
  };
  // A session opened keeps its hue; a row pointed at does so for as long.
  const kept = lit ?? chosen;
  const isThere = kept !== null && parts.some(({ key }) => key === kept);
  return parts.map((part, index) => {
    const { key, session, is, from, width } = part;
    const drawn = Math.max(SEAM, width - (index === parts.length - 1 ? 0 : SEAM));
    const word = wordOf(part);
    return (
      <span key={key} data-testid="computer-part" data-part={key} data-lit={(isThere && key === kept) || undefined}
        className={cn(PART_CLASS, isThere && key !== kept && 'opacity-(--opacity-stepped-back)')} style={{ background: session ? sessionColour(session.hue) : INK[is], clipPath: cutTo(track, from, drawn) }}>
        {word !== null && textWidth(word, WORD_PX) + 2 * WORD_PAD <= drawn ? (
          <span className={cn('absolute inset-y-0 flex items-center justify-center text-label leading-label', is === 'sessions' ? 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-on-accent)]' : 'text-[color:var(--color-text-primary)]')} style={{ left: from, width: drawn }}>{word}</span>
        ) : null}
      </span>
    );
  });
}

function DiskBar({ run, track, onCleanUp }: { run: DiskRun | null; track: number; onCleanUp: (() => void) | null }) {
  const t = useTranslations('workStatus.resources');
  const unread = useTranslations('workStatus.computer.verdict');
  const own = useTranslations('thisComputer');
  const disk = run && diskNow(run);
  const figures = disk ? diskFiguresOf(disk) : null;
  return (
    <Bar index={3} id="disk" name={t('disk')} track={track}
      figure={!figures ? (run?.isAnswered ? unread('unread') : null) : own.rich('glance.diskFree', { free: String(figures.freeGb), figure: (words) => <b className={cn(EMPHASIS, FREE_INK[figures.tone])}>{words}</b> })}>
      {figures ? <span className={PART_CLASS} style={{ background: 'var(--work-unheld-body)', clipPath: cutTo(track, 0, figures.usedShare * track) }} /> : null}
      {onCleanUp ? <button type="button" data-testid="computer-open-clean-up" aria-label={`${t('disk')}: ${own('view.cleanUp')}`} title={own('view.cleanUp')} onClick={onCleanUp} className="absolute inset-0 rounded-micro outline-hidden hover:bg-[color:var(--color-overlay-2)] focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[color:var(--color-indigo-focus-ring)]" /> : null}
    </Bar>
  );
}

function ReadingOff({ width }: { width: number }) {
  const t = useTranslations('workStatus');
  return (
    <div data-testid="computer-off" className="absolute left-4 top-3.5" style={{ width }}>
      <p className={cn('truncate', LABEL)}>{t('load.off')}</p>
      <div className="mt-1 flex items-center gap-4">
        <p className={cn('min-w-0 flex-1', QUIET)}>{t('reads.load.caption')}</p>
        <Button size="sm" variant="fill" onClick={() => writeLoadRead(true)}>{t('reads.turnOn')}</Button>
      </div>
    </div>
  );
}

interface TopBoxProps {
  /** `null`: not read yet. */
  facts: Facts | null;
  /** The last ones that told the cores: while these are measured again, their bar stays as it was. */
  before?: Facts | null;
  nowMs: number;
  isFolded: boolean;
  isOff?: boolean;
  isStale?: boolean;
  chosen?: string | null;
  lit?: string | null;
  disk: DiskRun | null;
  onCleanUp: (() => void) | null;
  /** The chart, at the edges of the lanes under it. */
  children?: ReactNode;
}

/** How much of this computer is taken, by whom, and beside it the last minutes. */
export function TopBox({ facts, before = null, nowMs, isFolded, isOff = false, isStale = false, chosen = null, lit = null, disk, onCleanUp, children }: TopBoxProps) {
  const t = useTranslations('workStatus.resources');
  const own = useTranslations('thisComputer.glance');
  const unread = useTranslations('workStatus.computer.verdict');
  const track = isFolded ? TRACK.folded : TRACK.full;
  const splitAt = (from: Facts | null, measure: Measure) => from && splitOf(from, sessionGroupsOf(from.sessions, nowMs, chosen), measure);
  const [read, gb] = [splitAt(facts, 'cores'), splitAt(facts, 'gb')];
  const isMeasuring = facts !== null && read === null;
  const cores = read ?? splitAt(before, 'cores');
  const partsOf = (split: typeof cores) => split && <Parts parts={barPartsOf(split, track, chosen ?? lit)} track={track} chosen={chosen} lit={lit} />;
  const gpu = facts?.mac.gpuPercent;
  return (
    <Plate tone="sunk" height={HEIGHT} testId="computer-top">
      {isOff ? <ReadingOff width={track + 160} /> : (
        <>
          <Bar index={0} id="cores" name={t('cpu')} track={track} isStale={isStale} figure={isMeasuring ? t('measuringCpu') : cores && own.rich('coresOf', { used: cores.used.toFixed(1), total: cores.total, figure: bold })}>{partsOf(cores)}</Bar>
          <Bar index={1} id="gpu" name="GPU" track={track} isStale={isStale} figure={gpu == null ? (facts?.isWhole ? unread('unread') : null) : <>{bold(Math.round(gpu))} %</>}>
            {gpu == null ? null : <span className={PART_CLASS} style={{ background: 'var(--work-unheld)', clipPath: cutTo(track, 0, Math.max(SEAM, (gpu / 100) * track)) }} />}
          </Bar>
          <Bar index={2} id="gb" name={t('memory')} track={track} isStale={isStale} figure={gb && own.rich('gbOf', { used: gb.used.toFixed(1), total: Math.round(gb.total), figure: bold })}>{partsOf(gb)}</Bar>
        </>
      )}
      <DiskBar run={disk} track={track} onCleanUp={onCleanUp} />
      {children}
    </Plate>
  );
}
