import { useEffect, useMemo, useRef, type MouseEvent, type ReactNode } from 'react';
import { Check, ChevronDown, ChevronRight, CopyCheck, Plus, TriangleAlert } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import type { FocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { FOLDED_AWAY, type FoldedList } from '@/shared/lib/navigation/use-folded-list';
import { useKeptScroll } from '@/shared/lib/navigation/use-kept-scroll';
import { useSlidingIndicator } from '@/shared/motion/use-sliding-indicator';
import { RowDisclosure } from '@/shared/ui';
import { RowList } from '@/shared/ui/controls/row-list';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { caseState, earlierCases, latestCases, withOpened, type CaseState, type JobWork, type TaughtCase } from '../model/job-work';
import { TALK } from '../model/job-talk';
import { rowLines } from '../model/row-lines';
import type { TeachFolder } from '../model/teach-folder';
import type { TeachAgent } from '../model/use-teach-folder';
import { CaseField } from './CaseField';
import type { ChangeWork } from './change-work';
import { ListHead } from './ListHead';
import { StateWords } from './StateWords';
import { TalkRow } from './TalkRow';
import { FOCUS_RING } from './teach-parts';

/** The row of the case `id`, for a focus that follows a press. */
export const rowKey = (id: number) => `row:${id}`;

/** Every case of the job, with the field for real work over them. The open one runs into the page beside it. */
export function CaseList({ folder, work, agent, fieldStands, isSettled, change, focus, onRun, onEnter, onTalk, id, list }: {
  id: string;
  /** On a narrow page, whether the cases stand where the open one would. */
  list: FoldedList;
  folder: TeachFolder;
  work: JobWork;
  agent: TeachAgent;
  fieldStands: boolean;
  /** Only made-up cases, and nothing left to ask of them. */
  isSettled: boolean;
  change: ChangeWork;
  focus: FocusIntent;
  onRun: () => void;
  /** Goes from a row to its letter. */
  onEnter: (id: number) => void;
  /** Opens the job's conversation; `null` while nothing here can hold one. */
  onTalk: (() => void) | null;
}) {
  const t = useTranslations('teachAi');
  const cases = latestCases(work);
  const earlier = earlierCases(work);
  const shown = work.earlierOpen ? [...cases, ...earlier] : cases;
  const isShown = shown.some((one) => one.id === work.opened);
  const { containerRef, itemRef, indicatorStyle, placed, animated } = useSlidingIndicator(isShown ? String(work.opened) : null, 'surface-y');
  const scroll = useKeptScroll(`${folder.rootPath}:teach-list:${work.id}`);
  const rows = useRef<HTMLUListElement>(null);
  const isArriving = useRef(true);
  useEffect(() => {
    // A returning page keeps its scroll.
    if (!isArriving.current) rows.current?.querySelector('[aria-current]')?.scrollIntoView?.({ block: 'nearest' });
    isArriving.current = false;
  }, [work.opened]);
  const setRows = useMemo(() => (element: HTMLUListElement | null) => {
    rows.current = element;
    containerRef(element);
  }, [containerRef]);
  const open = (id: number) => change((now) => withOpened(now, id));
  // One tab stop, also while the open case is folded away.
  const stop = isShown ? work.opened : shown[0]?.id;
  const row = (one: TaughtCase) => (
    <CaseRow
      key={one.id}
      one={one}
      state={caseState(work, one)}
      isOpen={one.id === work.opened}
      isPlaced={placed}
      isStop={one.id === stop}
      itemRef={itemRef(String(one.id))}
      buttonRef={focus.target(rowKey(one.id))}
      onOpen={() => open(one.id)}
      onEnter={() => {
        open(one.id);
        onEnter(one.id);
      }}
    />
  );
  const Fold = work.earlierOpen ? ChevronDown : ChevronRight;
  return (
    <div id={id} onClickCapture={list.onClickCapture} className={cn('flex w-75 flex-none flex-col bg-[color:var(--color-frame)] @max-fold/page:w-full @wide/page:w-90 @min-[1536px]/page:w-100', !list.isShown && FOLDED_AWAY)} data-testid="teach-list">
      <div className="flex-none px-3 pt-3">
        {fieldStands ? null : (
          <button
            type="button"
            onClick={() => change((now) => ({ ...now, fieldOpen: true }))}
            data-testid="teach-paste"
            className={cn('flex h-9 w-full items-center gap-2 rounded-chip border border-[color:var(--color-overlay-3)] bg-[color:var(--color-overlay-1)] px-3 text-left text-body leading-body text-[color:var(--color-text-tertiary)] transition-colors hover:bg-[color:var(--color-overlay-2)]', FOCUS_RING)}
          >
            <Plus size={ICON_SIZE.md} aria-hidden className="flex-none" />
            <span className="min-w-0 truncate">{t(work.madeUp ? 'case.pasteReal' : 'case.paste')}</span>
          </button>
        )}
        <RowDisclosure open={fieldStands} id="teach-field">
          <CaseField
            work={work}
            agent={agent}
            isOpened={work.fieldOpen}
            intro={isSettled ? t('made.nothingLeft') : null}
            change={change}
            onSplit={(split) => folder.setSplit(work.id, split)}
            onRun={onRun}
            onClose={work.fieldOpen && !isSettled && cases.length > 0 ? () => {
              change((now) => ({ ...now, fieldOpen: false }));
              focus.focus(() => document.querySelector<HTMLElement>('[data-testid=teach-paste]'));
            } : undefined}
          />
        </RowDisclosure>
      </div>
      {onTalk ? (
        <div className="flex-none pt-2 pl-2">
          <TalkRow talk={work.talk} isOpen={work.opened === TALK} onOpen={onTalk} />
        </div>
      ) : null}
      {/* A text that could not be handed over leaves no case, and why is said here. */}
      {cases.length > 0 || work.failed || work.run || work.declined ? <ListHead key={work.id} work={work} agent={agent} onStop={() => folder.stop(work.id)} onGoOn={() => void folder.goOn(work.id)} onFind={() => void folder.find(work.id)} /> : null}
      {cases.length > 0 ? (
        <div ref={scroll} className="atlas-scroll-quiet min-h-0 flex-1 scroll-pb-11 overflow-y-auto overscroll-contain">
          <RowList ref={setRows} label={t('results.label')} testId="teach-results" className="relative min-h-full pl-2" onWalk={(element) => open(Number(element.dataset.case))}>
            {placed ? (
              <li
                aria-hidden
                data-selection-indicator="surface-y"
                data-animated={animated ? 'true' : 'false'}
                className="motion-indicator rounded-l-card bg-[color:var(--color-elevated)]"
                style={indicatorStyle}
              />
            ) : null}
            {cases.map(row)}
            {earlier.length > 0 ? (
              <li className={cn('sticky bottom-0 z-1 bg-[color:var(--color-frame)] pr-3', !work.earlierOpen && 'mt-auto')}>
                <button
                  type="button"
                  aria-expanded={work.earlierOpen}
                  onClick={() => change((now) => ({ ...now, earlierOpen: !now.earlierOpen }))}
                  data-testid="teach-earlier"
                  className={cn('flex h-11 w-full items-center gap-3 border-t border-[color:var(--color-divider)] pl-3 text-left text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS_RING)}
                >
                  <Fold size={ICON_SIZE.md} aria-hidden className="flex-none" />
                  <span className="tabular-nums">{t('results.earlier', { count: earlier.length })}</span>
                </button>
              </li>
            ) : null}
            {work.earlierOpen ? earlier.map(row) : null}
          </RowList>
        </div>
      ) : null}
    </div>
  );
}

const AMBER = 'text-[color:var(--color-status-warning)]';
const DOT = <span className="size-1.5 rounded-full bg-[color:var(--color-status-warning)]" />;
const WARNS = <TriangleAlert size={ICON_SIZE.md} className={AMBER} />;
const STRONG = 'font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';
const SECONDARY = 'text-[color:var(--color-text-secondary)]';
const QUIET = 'text-[color:var(--color-text-tertiary)]';

/** What a row looks like in each state: its mark, the ink of its first line, and whether its second line asks for something. */
const LOOK: Record<CaseState['kind'], { mark: ReactNode; ink: string; asks: boolean }> = {
  writing: { mark: <span className="motion-writing-dot" />, ink: SECONDARY, asks: false },
  waiting: { mark: null, ink: QUIET, asks: false },
  left: { mark: null, ink: QUIET, asks: false },
  held: { mark: WARNS, ink: STRONG, asks: true },
  asks: { mark: DOT, ink: STRONG, asks: true },
  copied: { mark: <CopyCheck size={ICON_SIZE.md} className={QUIET} />, ink: QUIET, asks: false },
  doubt: { mark: WARNS, ink: STRONG, asks: true },
  fill: { mark: DOT, ink: STRONG, asks: true },
  done: { mark: <Check size={ICON_SIZE.md} className={SECONDARY} />, ink: SECONDARY, asks: false },
};

function CaseRow({ one, state, isOpen, isPlaced, isStop, itemRef, buttonRef, onOpen, onEnter }: {
  one: TaughtCase;
  state: CaseState;
  isOpen: boolean;
  /** The sliding ground stands; until then the open row paints its own. */
  isPlaced: boolean;
  isStop: boolean;
  itemRef: (element: HTMLElement | null) => void;
  buttonRef: (element: HTMLElement | null) => void;
  onOpen: () => void;
  onEnter: () => void;
}) {
  const [first, second] = useMemo(() => rowLines(one.text), [one.text]);
  const { mark, ink, asks } = LOOK[state.kind];
  const under = state.kind === 'done' ? second : <StateWords state={state} />;
  const press = (event: MouseEvent<HTMLButtonElement>) => {
    // WebKit gives a pressed button no focus, and the arrows go on from here.
    event.currentTarget.focus({ preventScroll: true });
    onOpen();
  };
  return (
    <li ref={itemRef} data-testid="teach-row" data-state={state.kind} className="relative">
      <button
        ref={buttonRef}
        type="button"
        data-row
        data-case={one.id}
        aria-current={isOpen ? 'true' : undefined}
        tabIndex={isStop ? 0 : -1}
        onClick={press}
        onKeyDown={(event) => {
          if (event.key !== 'Enter') return;
          event.preventDefault();
          onEnter();
        }}
        className={cn('flex h-12.5 w-full items-center gap-3 rounded-l-card pr-5 pl-3 text-left transition-colors', FOCUS_RING, isOpen ? !isPlaced && 'bg-[color:var(--color-elevated)]' : 'hover:bg-[color:var(--color-overlay-1)]')}
      >
        <span key={state.kind} aria-hidden className="motion-swap-in grid w-3.5 flex-none place-items-center">{mark}</span>
        <span className="min-w-0 flex-1">
          <span className={cn('block truncate text-body leading-[1.125rem]', isOpen ? STRONG : ink)}>{first}</span>
          {under === null ? null : <span key={state.kind} className={cn('motion-swap-in block truncate text-label leading-label tabular-nums', asks ? AMBER : QUIET)}>{under}</span>}
        </span>
      </button>
    </li>
  );
}
