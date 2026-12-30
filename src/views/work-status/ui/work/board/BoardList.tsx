import { useRef, useState, type ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useRowGlide } from '@/shared/lib/list-rows/use-row-glide';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { useFrozen } from '@/widgets/work-monitor';

import { inHeldPlaces, type BoardGroup, type BoardGroupKey, type BoardLine } from '../../../model/board/board-lines';
import { useHandHold } from '../use-hand-hold';
import { FOCUS_CLASS } from '../work-classes';
import { BOARD_COLUMNS_CLASS, BoardRow } from './BoardRow';

/** What is over or never began stands folded under what goes on. */
const FOLDS: ReadonlySet<BoardGroupKey> = new Set(['unchanged', 'merged']);

interface BoardListProps {
  groups: readonly BoardGroup[];
  chosen: string | null;
  nowMs: number;
  projectOf: (line: BoardLine) => string | null;
  /** What stands at a group's end, such as the press that clears merged ones away. */
  asideOf: (key: BoardGroupKey) => ReactNode;
  onChoose: (line: BoardLine) => void;
  onEnter: (line: BoardLine) => void;
}

/** Every worktree in one line, by who needs the person first. No row moves while the hand is among them. */
export function BoardList({ groups, chosen, nowMs, projectOf, asideOf, onChoose, onEnter }: BoardListProps) {
  const t = useTranslations('workStatus.board');
  const pane = useRef<HTMLDivElement>(null);
  const held = useHandHold(pane);
  const [places] = useFrozen(groups.map(({ key, lines }) => ({ key, lines: lines.map((line) => line.key) })), held);
  const shown = held ? inHeldPlaces(groups, places) : groups;
  const [turned, setTurned] = useState<Partial<Record<BoardGroupKey, boolean>>>({});
  const isAnyOpen = shown.some(({ key }) => !FOLDS.has(key));
  const isGroupOpen = (key: BoardGroupKey) => !FOLDS.has(key) || (turned[key] ?? !isAnyOpen);
  const talksWithOpen = new Set(shown.flatMap(({ lines }) => lines.find((line) => line.key === chosen)?.talks ?? []).map(({ key }) => key));
  useRowGlide(pane, shown.flatMap(({ key, lines }) => (isGroupOpen(key) ? lines.map((line) => line.key) : [])).join());
  return (
    <div ref={pane} data-testid="board-list" data-board-list className="relative min-h-0 flex-1 overflow-y-auto overscroll-contain pb-4 pt-3 [scrollbar-width:none]">
      {shown.map(({ key, lines }, place) => {
        const isOpen = isGroupOpen(key);
        const label = <><span className="font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{t(`group.${key}`)}</span><span className="tabular-nums text-[color:var(--color-text-tertiary)]">{lines.length}</span></>;
        return (
          <section key={key} data-testid={`board-group-${key}`} aria-label={t(`group.${key}`)} className={place === 0 ? undefined : 'mt-2.5'}>
            <div className="mx-2 flex h-8 items-center px-3 text-body leading-body">
              {FOLDS.has(key) ? (
                <button type="button" aria-expanded={isOpen} onClick={() => setTurned((before) => ({ ...before, [key]: !isOpen }))} className={cn('-ml-1.5 flex items-center gap-2 rounded-chip px-1.5 py-1', FOCUS_CLASS)}>
                  <ChevronRight aria-hidden size={ICON_SIZE.sm} className={cn('-mr-0.5 text-[color:var(--color-text-tertiary)] transition-transform', isOpen && 'rotate-90')} />
                  {label}
                </button>
              ) : place === 0 ? (
                <h3 className={cn(BOARD_COLUMNS_CLASS, 'w-full')}>
                  <span className="flex items-center gap-2">{label}</span>
                  <span aria-hidden className="font-normal text-[color:var(--color-text-tertiary)]">{t('column.now')}</span>
                  <span aria-hidden className="hidden font-normal text-[color:var(--color-text-tertiary)] @min-[36rem]/board:block">{t('column.hour')}</span>
                </h3>
              ) : <h3 className="flex items-center gap-2">{label}</h3>}
              {asideOf(key)}
            </div>
            {isOpen ? <ul>{lines.map((line) => <BoardRow key={line.key} line={line} isOpen={line.key === chosen} talksWithOpen={talksWithOpen.has(line.key)} project={projectOf(line)} nowMs={nowMs} onChoose={() => onChoose(line)} onEnter={() => onEnter(line)} />)}</ul> : null}
          </section>
        );
      })}
    </div>
  );
}
