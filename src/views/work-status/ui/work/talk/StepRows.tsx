import { memo, useId, useState, type ReactNode } from 'react';
import { ChevronRight, FilePen, FileSearch, SquareTerminal, Wrench, type LucideIcon } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import { cn } from '@/shared/lib/cn';

import { aboutStep, actOf, cameTo, type StepLine, type StepsOfKind } from '../../../model/talk/talk-rows';
import { ADDED_CLASS, REMOVED_CLASS, useLineFigures } from '../Lines';
import { FOCUS_CLASS } from '../work-classes';
import { StepOutput } from './StepOutput';
import { CODE_CLASS, PRESSED_CLASS, STEP_CLASS } from './talk-classes';
import type { TalkOf } from './use-agent-talk';
import { useShownCommand } from './use-shown-command';

const COUNTED = { changed: 'changedFiles', ran: 'ranCommands', read: 'readFiles', used: 'usedTools' } as const;

export function Figures({ lines }: { lines: { added: number; removed: number } }) {
  const { added, removed } = useLineFigures()(lines);
  return (
    <span className="flex gap-2 tabular-nums">
      {added ? <span className={ADDED_CLASS}>{added}</span> : null}
      {removed ? <span className={REMOVED_CLASS}>{removed}</span> : null}
    </span>
  );
}

/** A row that opens: its sign hangs left of the text, so the text of every row begins in one line. */
export function OpenedBy({ isOpen, label, onPress, className, children }: { isOpen: boolean; label: string; onPress: () => void; className: string; children: ReactNode }) {
  return (
    <button type="button" aria-expanded={isOpen} aria-label={label} onClick={onPress} className={cn('group/row relative', STEP_CLASS, PRESSED_CLASS, className)}>
      <ChevronRight aria-hidden size={12} className={cn('absolute -left-5 top-1/2 -mt-1.5 text-[color:var(--color-text-tertiary)] transition-transform duration-[var(--motion-fast)] group-hover/row:text-[color:var(--color-text-primary)] motion-reduce:transition-none', isOpen && 'rotate-90')} />
      {children}
    </button>
  );
}

/** One step of an opened row. */
function StepRow({ of, line, isAlone, onPress }: { of: TalkOf; line: StepLine; isAlone: boolean; onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const stopped = useTranslations('workStatus.startWork')('stopped');
  const { step, state, returned } = line.body;
  const shownOf = useShownCommand();
  // Alone it was opened by the press on its own row.
  const [isOpen, setIsOpen] = useState(isAlone);
  const act = actOf(step);
  const came = cameTo(state);
  const outcome = came === null ? '' : came === 'stopped' ? stopped : t(came);
  const [name, about] = act === 'used' ? [spelledOut(step.tool), step.description ?? step.command ?? step.files.join(', ')] : [t(act), aboutStep(step)];
  const { shown, whole } = shownOf(about);
  const label = [name, shown, outcome].filter(Boolean).join(', ');
  const parts = (
    <>
      <span className="truncate text-[color:var(--color-text-tertiary)]">{name}</span>
      <span title={whole} className={cn(CODE_CLASS, 'truncate text-[color:var(--color-text-secondary)]')}>{shown}</span>
      <span className="tabular-nums text-[color:var(--color-text-tertiary)]">{outcome || (act === 'changed' && step.changed ? <Figures lines={step.changed} /> : null)}</span>
    </>
  );
  const box = 'min-h-6 py-0.5';
  const hasMore = returned === 'kept' || step.isCut || step.command !== null || (act === 'changed' && returned !== 'let-go');
  if (!hasMore) return <div data-testid="talk-step" className={cn(STEP_CLASS, box)}>{parts}</div>;
  return (
    <div data-testid="talk-step">
      <OpenedBy isOpen={isOpen} label={label} className={box} onPress={() => { onPress(); setIsOpen(!isOpen); }}>{parts}</OpenedBy>
      {isOpen ? <div className="py-1.5"><StepOutput of={of} id={line.id} body={line.body} label={label} /></div> : null}
    </div>
  );
}

const MARK: Record<StepsOfKind['act'], LucideIcon> = { changed: FilePen, ran: SquareTerminal, read: FileSearch, used: Wrench };

/** Every step of one kind between two texts, by the names it was about; pressed, its steps stand under the row. */
function KindChip({ kind: { act, count, names, more, failed, passedSince, lines }, isOpen, controls, onPress }: { kind: StepsOfKind; isOpen: boolean; controls: string; onPress: () => void }) {
  const t = useTranslations('workStatus.conversation');
  const shownOf = useShownCommand();
  const words = t(COUNTED[act], { count });
  const { shown, whole } = shownOf(names.join(', '));
  const outcome = failed > 0 ? t(passedSince ? 'failedThenPassed' : 'failedCount', { count: failed }) : '';
  const left = more > 0 ? t('andMore', { count: more }) : '';
  const Mark = MARK[act];
  return (
    <button
      type="button"
      data-testid="talk-steps"
      data-act={act}
      aria-expanded={isOpen}
      aria-controls={controls}
      aria-label={[words, [shown, left].filter(Boolean).join(' '), outcome].filter(Boolean).join(', ')}
      title={whole ? `${words}: ${whole}` : words}
      onClick={onPress}
      className={cn('group/row flex h-7.5 min-w-0 max-w-full items-center gap-2 rounded-card px-2.5 text-label leading-label tabular-nums text-[color:var(--color-text-tertiary)] transition-colors hover:text-[color:var(--color-text-secondary)]', isOpen ? 'bg-[color:var(--color-overlay-3)] text-[color:var(--color-text-secondary)]' : 'bg-[color:var(--color-overlay-2)] hover:bg-[color:var(--color-overlay-3)]', FOCUS_CLASS)}
    >
      <Mark aria-hidden size={13} className="flex-none" />
      <span className={cn(CODE_CLASS, 'min-w-0 truncate')}>{shown || words}</span>
      {left ? <span className="flex-none">{left}</span> : null}
      {lines ? <Figures lines={lines} /> : null}
      {outcome ? <span className={cn('flex-none', !passedSince && 'text-[color:var(--workshop-act-text)]')}>{outcome}</span> : null}
      <ChevronRight aria-hidden size={12} className={cn('flex-none transition-transform duration-[var(--motion-fast)] motion-reduce:transition-none', isOpen && 'rotate-90')} />
    </button>
  );
}

export const StepRows = memo(function StepRows({ of, kinds, onPress }: { of: TalkOf; kinds: readonly StepsOfKind[]; onPress: () => void }) {
  const [open, setOpen] = useState<StepsOfKind['act'] | null>(null);
  const listId = useId();
  const shown = kinds.find(({ act }) => act === open);
  return (
    <div>
      <div className="flex flex-wrap gap-1.5">
        {kinds.map((kind) => <KindChip key={kind.act} kind={kind} isOpen={kind.act === open} controls={listId} onPress={() => { onPress(); setOpen(kind.act === open ? null : kind.act); }} />)}
      </div>
      <div id={listId} className={cn(shown && 'pl-5 pt-1.5')}>{shown?.steps.map((line) => <StepRow key={line.id} of={of} line={line} isAlone={shown.steps.length === 1} onPress={onPress} />)}</div>
    </div>
  );
});
