import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { MiddleCutName } from '@/shared/ui/middle-cut-name/middle-cut-name';
import { ADDED_CLASS, REMOVED_CLASS, StateGlyph, type RowGlyph } from '@/widgets/work-monitor';

import type { AskedOnScreen } from '../../../model/while-closed/asked-on-screen';
import type { MeanwhileNow } from '../../../model/while-closed/meanwhile-now';
import { linesOf } from '../../../model/work/changed-parts';
import type { NotAsked } from '../../../model/work/asked-steps';
import type { TaskChangesRead } from '../../../model/work/changes-reader';
import { plain } from '../came/SaidText';
import { useTroubleWords } from '../left/send-to-agent';
import { useLineFigures } from '../Lines';
import { ActivityBars } from './ActivityBars';
import { ScreenAsks } from './ScreenAsks';

const MOST_FILES = 4;
const GLYPH: Record<MeanwhileNow['is'], RowGlyph> = { waits: 'waits', failed: 'stopped', stopped: 'stopped', left: 'stopped', finished: 'done', works: 'works' };

/** What its one press does: answers in the terminal, goes on, shows what changed, or opens the task. */
export type MeanwhileAct = 'answer' | 'goOn' | 'see' | 'open';

export interface MeanwhileCardProps {
  name: string;
  /** The command of its agent. */
  program: string;
  now: MeanwhileNow;
  act: MeanwhileAct | null;
  /** The press that comes first on the page. */
  isFirst: boolean;
  /** Of many tasks each has one line. */
  isLow: boolean;
  bars: readonly number[];
  /** Of one that waits, its screen. */
  screen: AskedOnScreen | null;
  /** What its agent said last. */
  words: string | null;
  changes: TaskChangesRead | null;
  isBusy: boolean;
  /** Why the press began nothing. */
  trouble: NotAsked | null;
  clock: (atMs: number) => string;
  onAct: () => void;
}

/** One task on the page of the time without Atlas: what it did along that time, how it stands, and the one press it needs. */
export function MeanwhileCard({ name, program, now, act, isFirst, isLow, bars, screen, words, changes, isBusy, trouble, clock, onAct }: MeanwhileCardProps) {
  const t = useTranslations('workStatus.whileClosed');
  const troubleWords = useTroubleWords(program);
  const waits = now.is === 'waits';
  const atMs = 'atMs' in now ? now.atMs : null;
  const stands = now.is === 'works' || now.is === 'left' ? t(`now.${now.is}`) : atMs === null ? t(`now.${now.is}`) : t(`now.${now.is === 'waits' ? 'waitsSince' : `${now.is}At`}`, { time: clock(atMs) });
  const line = waits ? (screen?.asked[0] ?? null) : words;
  const isCode = waits || now.is === 'failed';
  return (
    <li
      data-testid="while-closed-task"
      data-now={now.is}
      className={cn(
        'grid items-start rounded-card px-6 shadow-[inset_0_1px_0_var(--color-overlay-2)]',
        'grid-cols-[minmax(0,1fr)_auto] gap-x-4 @min-[56rem]/while-closed:grid-cols-[minmax(0,1fr)_34rem_8.25rem] @min-[56rem]/while-closed:gap-x-6',
        isLow ? 'gap-y-1 py-2.5' : 'gap-y-2.5 py-4',
        waits ? 'bg-(--terminal-ground)' : 'bg-[color:var(--color-raised)]',
      )}
    >
      <div className={cn('col-start-1 row-start-1 min-w-0', !isLow && 'pt-1')}>
        <h3 title={name} className="truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{name}</h3>
        {line !== null && (isLow || !waits) ? (
          <p className={cn(isLow ? 'truncate' : 'mt-1.5 line-clamp-3 whitespace-pre-line', isCode ? 'font-terminal text-code leading-code [font-variant-ligatures:none]' : 'text-body leading-body', 'text-[color:var(--color-text-secondary)]')}>{plain(isLow ? line.trim().split('\n')[0]! : line)}</p>
        ) : null}
      </div>
      <div className="col-span-2 row-start-2 min-w-0 @min-[56rem]/while-closed:col-span-1 @min-[56rem]/while-closed:col-start-2 @min-[56rem]/while-closed:row-start-1">
        <p className="flex h-8 items-center gap-3 whitespace-nowrap text-body leading-body">
          <ActivityBars bars={bars} isWorking={now.is === 'works'} />
          <span className="flex min-w-0 items-center gap-2">
            <StateGlyph glyph={GLYPH[now.is]} />
            <span className={cn('truncate tabular-nums', now.is === 'failed' ? 'text-[color:var(--color-status-danger)]' : 'text-[color:var(--color-text-primary)]')}>{stands}</span>
          </span>
        </p>
        {isLow || waits || changes?.kind !== 'read' ? null : <Files files={changes.files} />}
      </div>
      <div className="col-start-2 row-start-1 flex justify-end @min-[56rem]/while-closed:col-start-3">
        {act ? <Button variant={isFirst ? 'primary' : 'outline'} size={isLow ? 'sm' : 'md'} busy={isBusy} className="w-33" data-testid="while-closed-act" data-act={act} onClick={onAct}>{t(`does.${act}`)}</Button> : null}
      </div>
      {trouble ? <p role="alert" className="col-span-full text-body leading-body text-[color:var(--color-text-primary)]">{troubleWords(trouble)}</p> : null}
      {waits && !isLow && screen ? <div className="col-span-full min-w-0 pb-2"><ScreenAsks screen={screen} /></div> : null}
    </li>
  );
}

/** The newest files it changed, with their lines. Left out where the page has no room beside the words. */
function Files({ files }: { files: Extract<TaskChangesRead, { kind: 'read' }>['files'] }) {
  const t = useTranslations('workStatus.whileClosed');
  const figuresOf = useLineFigures();
  if (files.length === 0) return null;
  return (
    <ul className="mt-2 hidden grid-cols-2 gap-x-8 gap-y-2 text-body leading-body text-[color:var(--color-text-secondary)] @min-[56rem]/while-closed:grid">
      {files.slice(0, MOST_FILES).map((file) => {
        const { added, removed } = figuresOf(linesOf(file));
        return (
          <li key={file.path} title={file.path} className="flex min-w-0 tabular-nums">
            <MiddleCutName path={plain(file.path)} keepEnd={9} isSaidAround testId="while-closed-file" className="min-w-0 flex-1" />
            <span className={cn('w-10 flex-none text-right', ADDED_CLASS)}>{added}</span>
            <span className={cn('w-10 flex-none text-right', REMOVED_CLASS)}>{removed}</span>
          </li>
        );
      })}
      {files.length > MOST_FILES ? <li className="text-[color:var(--color-text-tertiary)]">{t('moreFiles', { count: files.length - MOST_FILES })}</li> : null}
    </ul>
  );
}
