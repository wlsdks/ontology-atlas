import { useState } from 'react';
import { ChevronRight, SquareTerminal } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { fitWords } from '@/shared/ui/step-line/fit-words';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { useAge, useAgeWords } from '@/widgets/work-monitor';
import { doesOf } from '../../../model/board/step-does';
import type { SubagentDoes, SubagentRow } from '../../../model/work/subagents';
import { WaitAge } from '../head/WaitingMark';
import { Stem } from '../list/Stem';
import { StateGlyph, type RowGlyph } from '../StateGlyph';
import { FOCUS_CLASS, RAISED_CLASS } from '../work-classes';

/** With more rows than this the done ones fold into one line. */
const MOST_ROWS = 6;
/** Letters of the code face that a line has room for beside its verb. */
const COMMAND_ROOM = 34;
const TERTIARY = 'text-[color:var(--color-text-tertiary)]';

export const SUBAGENT_GLYPH: Record<SubagentDoes, RowGlyph> = { waits: 'waits', works: 'works', quiet: 'silent', unsure: 'idle', done: 'done' };

function Quiet({ sinceMs, nowMs }: { sinceMs: number; nowMs: number }) {
  return useTranslations('workStatus.row.subagent')('quiet', { age: useAge(sinceMs, nowMs).words });
}

function Ended({ atMs, nowMs }: { atMs: number; nowMs: number }) {
  return useTranslations('workStatus.row.subagent')('ended', { age: useAge(atMs, nowMs).words });
}

/** How long it has been at it, has waited, or took. */
export function SubagentTime({ row: { does, beganAtMs, sinceMs }, nowMs }: { row: SubagentRow; nowMs: number }) {
  const t = useTranslations('workStatus.conversation');
  const ageWords = useAgeWords();
  if (does === 'done') {
    const tookMs = beganAtMs === null || sinceMs === null ? 0 : sinceMs - beganAtMs;
    return tookMs < 1000 ? null : t('took', { duration: ageWords(stepAgeOf(0, tookMs, 'active').text) });
  }
  const fromMs = does === 'waits' ? sinceMs : beganAtMs;
  return fromMs === null ? null : <WaitAge sinceMs={fromMs} nowMs={nowMs} />;
}

function SecondLine({ row: { does, step, sinceMs }, nowMs }: { row: SubagentRow; nowMs: number }) {
  const t = useTranslations('workStatus');
  if (does === 'done') return sinceMs === null ? null : <Ended atMs={sinceMs} nowMs={nowMs} />;
  if (does === 'quiet') return sinceMs === null ? null : <Quiet sinceMs={sinceMs} nowMs={nowMs} />;
  const line = step?.step.line;
  const about = !line ? null : line.scriptLines !== null ? line.description : <code title={line.full ?? line.words.join(' ')} className="font-terminal text-code [font-variant-ligatures:none]">{fitWords(line.words, COMMAND_ROOM)}</code>;
  const verb = does === 'waits' ? <span className="text-[color:var(--color-status-warning)]">{t('subagents.needsYou')}</span> : step ? t(`outside.does.${doesOf(step.step)}`) : does === 'works' ? t('group.working') : null;
  return <>{verb}{verb && about ? <span aria-hidden className="inline-block w-1.75" /> : null}{about}</>;
}

const ROW_CLASS = 'grid min-h-13 w-full content-center items-center gap-x-2.5 gap-y-0.5 rounded-[inherit] py-1.75 pr-3 text-left';
const placeClass = (isOpen: boolean, isPress: boolean) => cn('relative mx-1 rounded-card transition-colors', isOpen ? 'bg-[color:var(--color-overlay-3)]' : isPress && 'hover:bg-[color:var(--color-overlay-2)]');

function Row({ row, isOpen, nowMs, onPress }: { row: SubagentRow; isOpen: boolean; nowMs: number; /** Absent where nothing of it can be opened. */ onPress?: () => void }) {
  const { does, name } = row;
  const isStrong = isOpen || does === 'waits';
  const parts = (
    <>
      <span className="grid size-3.5"><StateGlyph glyph={SUBAGENT_GLYPH[does]} isQuiet /></span>
      <span title={name} className={cn('truncate text-body leading-body', isStrong && 'font-[var(--font-weight-emphasis)]', does === 'done' && !isOpen ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-primary)]')}>{name}</span>
      <span className={cn('text-label leading-label tabular-nums', does === 'waits' ? 'text-[color:var(--color-status-warning)]' : isOpen ? 'text-[color:var(--color-text-secondary)]' : TERTIARY)}><SubagentTime row={row} nowMs={nowMs} /></span>
      <span className={cn('col-start-2 -col-end-1 h-4 truncate text-label leading-label tabular-nums', isOpen ? 'text-[color:var(--color-text-secondary)]' : TERTIARY)}><SecondLine row={row} nowMs={nowMs} /></span>
    </>
  );
  const className = cn(ROW_CLASS, 'grid-cols-[0.875rem_minmax(0,1fr)_auto] pl-10');
  return (
    <li data-testid="work-subagent" data-does={does} className={cn('group/row', placeClass(isOpen, onPress !== undefined))}>
      <Stem place="worktree" />
      {onPress ? <button type="button" aria-current={isOpen || undefined} onClick={onPress} className={cn(className, FOCUS_CLASS)}>{parts}</button> : <div className={className}>{parts}</div>}
    </li>
  );
}

function Fold({ isOpen, words, className, onPress }: { isOpen: boolean; words: string; className: string; onPress: () => void }) {
  return (
    <button type="button" data-testid="work-subagents-fold" aria-expanded={isOpen} onClick={onPress} className={cn('flex flex-none items-center gap-2.5 text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS, className)}>
      <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('flex-none text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isOpen && 'rotate-90')} />
      {words}
    </button>
  );
}

export interface SubagentsCardProps {
  rows: readonly SubagentRow[];
  /** The lead is at a turn. */
  isAtWork: boolean;
  /** The one whose record is in the middle; `null` while the agent itself stands there, `undefined` while neither does. */
  open: string | null | undefined;
  /** What the middle shows of the agent itself. */
  place: 'talk' | 'terminal';
  nowMs: number;
  onOpen: (subagent: string | null) => void;
}

/** Who works in the open conversation: the agent itself and under it each subagent, which a press brings to the middle. Once all rest it is one line. */
export function SubagentsCard({ rows, isAtWork, open, place, nowMs, onOpen }: SubagentsCardProps) {
  const t = useTranslations('workStatus.subagents');
  const views = useTranslations('workStatus.conversation.view');
  const [showsDone, setShowsDone] = useState(false);
  if (rows.length === 0) return null;
  const done = rows.filter(({ does }) => does === 'done');
  const busy = rows.length - done.length;
  const isResting = !isAtWork && busy === 0;
  const isUnfolded = showsDone || done.some(({ id }) => id !== null && id === open);
  const folds = isResting || rows.length > MOST_ROWS;
  const shown = folds && !isUnfolded ? rows.filter(({ does }) => does !== 'done') : rows;
  const list = shown.length === 0 ? null : (
    <ul className="atlas-scroll-quiet min-h-0 overflow-y-auto overscroll-contain">
      {shown.map((row) => <Row key={row.key} row={row} isOpen={row.id !== null && row.id === open} nowMs={nowMs} onPress={row.does === 'waits' ? () => onOpen(null) : row.id === null ? undefined : () => onOpen(row.id)} />)}
    </ul>
  );
  if (isResting) {
    return (
      <section aria-label={t('label')} data-testid="work-subagents" data-subagents className={cn('flex max-h-[55%] flex-none flex-col rounded-panel', RAISED_CLASS, isUnfolded && 'pb-1')}>
        <Fold isOpen={isUnfolded} words={t('done', { count: done.length })} className="h-11 rounded-panel px-4" onPress={() => setShowsDone(!isUnfolded)} />
        {list}
      </section>
    );
  }
  return (
    <section aria-label={t('label')} data-testid="work-subagents" data-subagents className={cn('flex max-h-[55%] flex-none flex-col rounded-panel py-1', RAISED_CLASS)}>
      <div className={cn('flex-none', placeClass(open === null, true))}>
        <button type="button" data-testid="work-subagents-lead" aria-current={open === null || undefined} onClick={() => onOpen(null)} className={cn(ROW_CLASS, 'grid-cols-[1.25rem_minmax(0,1fr)] pl-3', FOCUS_CLASS)}>
          <SquareTerminal aria-hidden size={ICON_SIZE.md} className="row-span-2 justify-self-center text-[color:var(--color-text-secondary)]" />
          <span className="truncate text-body-lg leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{views(place)}</span>
          <span className={cn('col-start-2 h-4 truncate text-label leading-label tabular-nums', open === null ? 'text-[color:var(--color-text-secondary)]' : TERTIARY)}>{busy > 0 ? t('working', { count: busy }) : t('allDone')}</span>
        </button>
      </div>
      {list}
      {folds ? <Fold isOpen={isUnfolded} words={t('doneToo', { count: done.length })} className={cn('mx-1 h-9 rounded-card pl-10 pr-3', done.length === 0 && 'hidden')} onPress={() => setShowsDone(!isUnfolded)} /> : null}
    </section>
  );
}
