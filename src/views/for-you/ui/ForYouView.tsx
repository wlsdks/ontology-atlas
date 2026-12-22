import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useLocale, useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { harnessImproveWriteError, type HarnessImproveKind, type HarnessImproveProposal, type HarnessImproveWriteError } from '@/shared/lib/harness-improve/tauri-harness-improve';
import { cn } from '@/shared/lib/cn';
import { blockingSurfaceOpen } from '@/shared/lib/keyboard/use-destination-shortcuts';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { MOTION } from '@/shared/motion/tokens';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { controlClass, FeatureStage, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';

import { FOR_YOU_GROUP_ORDER, forYouGroups, forYouHead, forYouRowKey, waitAge, type ForYouGroups, type ForYouHead, type ForYouRow } from '../model/for-you-row';
import type { ForYouHarnessActions, ForYouSourceReads, SourceRead } from '../model/use-for-you-sources';
import { ForYouCalm } from './ForYouCalm';
import { GROUP_PAGE, QUESTIONS_FIRST, QueueGroupSection, type QueueGroup } from './ForYouQueue';
import { ForYouStage } from './ForYouStage';
import { kindTitle, type ForYouT } from './harness-text';
import { type ForYouKeepState } from './ProposalStage';
import { PaneScroll } from './stage-parts';
import { useStageSwap } from './use-stage-swap';

/** The screen that shows why each source could not be read. */
const NOT_READ_DOOR = {
  sessions: DESTINATION_ADDRESS.workStatus,
  harness: DESTINATION_ADDRESS.architecture,
  vault: DESTINATION_ADDRESS.unverified,
} as const satisfies Record<'sessions' | 'harness' | 'vault', AppAddress>;

/** How long after a Keep ends the next one waits, past a double click or a second Enter. */
const KEEP_SETTLE_MS = 400;

export type ForYouState = 'no-folder' | 'reading' | 'ready';

export interface ForYouViewProps {
  state: ForYouState;
  reads: ForYouSourceReads;
  nowMs: number;
  /** The folder's name while it opens. */
  folderName?: string | null;
  /** Opens where the row is decided. */
  onOpen: (row: ForYouRow) => void;
  /** The key to select first, as the page last left it; the first row when it is gone. */
  initialKey?: { key: string; index: number } | null;
  onSelect?: (selected: { key: string; index: number }) => void;
  /** The open-a-folder action of the no-folder stage. */
  openFolder?: ReactNode;
  /** Improve's Not now and its undo; without them a proposal offers no Not now here. */
  harnessActions?: ForYouHarnessActions;
}

/**
 * The head's sentence: stopped agents first, then what else waits by kind, then how old the oldest
 * decision is. The age goes when agents are stopped, since theirs is the wait that matters.
 */
export function headLineOf(t: ForYouT, head: ForYouHead, locale: string): string {
  const parts = [
    head.questions ? t('head.part.questions', { count: head.questions }) : null,
    head.kept ? t('head.part.kept', { count: head.kept }) : null,
    head.harness ? t('head.part.harness', { count: head.harness }) : null,
  ].filter((part): part is string => part !== null);
  const [a = '', b = '', c = ''] = parts;
  const listed = parts.length === 3 ? t('head.join.three', { a, b, c }) : parts.length === 2 ? t('head.join.two', { a, b }) : parts[0] ?? null;
  const said = [
    head.stopped ? t('head.stopped', { count: head.stopped }) : null,
    listed ? t(head.stopped ? 'head.waitingToo' : 'head.waiting', { parts: listed }) : null,
    !head.stopped && head.longestMs !== null ? t('head.oldest', { age: waitAge(head.longestMs, locale) }) : null,
  ];
  return said.filter(Boolean).join(' · ');
}

const rowsOf = <T,>(read: SourceRead<T>): readonly T[] => (read.status === 'ready' ? read.rows : []);

/** The groups the page draws from the reads, each source in its order, less the proposals set aside. */
export function groupsOfReads(reads: ForYouSourceReads, setAside: ReadonlySet<HarnessImproveKind> = new Set()): ForYouGroups {
  const vault = rowsOf(reads.vault);
  return forYouGroups({
    asks: reads.asks,
    sessions: rowsOf(reads.sessions),
    kept: vault.flatMap((row) => (row.kind === 'kept' ? [row] : [])),
    questions: vault.flatMap((row) => (row.kind === 'question' ? [row] : [])),
    proposals: rowsOf(reads.harness).filter((proposal) => !setAside.has(proposal.kind)),
  });
}

/**
 * Not now and Keep from this page. Not now: the row leaves at once, Improve records it, and a toast
 * offers Undo. Keep: Improve's own Keep runs; once it has written, the row leaves and a toast names
 * the file and offers Undo; a refused Keep wrote nothing, so the row stays with the reason. A
 * proposal stays out until Improve's next read leaves it out, or until Undo brings it back.
 */
function useDecidedHere(proposals: readonly HarnessImproveProposal[], actions: ForYouHarnessActions | undefined) {
  const t = useTranslations('forYou');
  const tImprove = useTranslations('harnessImprove');
  const locale = useLocale();
  const toast = useToast();
  const [setAside, setSetAside] = useState<ReadonlySet<HarnessImproveKind>>(new Set());
  const setAsideNow = useRef(setAside);
  useEffect(() => {
    setAsideNow.current = setAside;
  });
  const [keepState, setKeepState] = useState<ForYouKeepState>({ keeping: null, refused: new Map() });
  const pending = useRef(new Map<HarnessImproveKind, Promise<void>>());
  const keeping = useRef<HarnessImproveKind | null>(null);
  /**
   * After a Keep ends, the next waits for this time and, when Enter was held as it ended, for that
   * Enter to come up: a press meant for the kept proposal never lands on the one that replaced it.
   */
  const settled = useRef<{ until: number; enterUp: boolean }>({ until: 0, enterUp: true });
  const enterHeld = useRef(false);
  useEffect(() => {
    const down = (event: KeyboardEvent) => {
      if (event.key === 'Enter' && !isImeComposing(event)) enterHeld.current = true;
    };
    const up = (event: KeyboardEvent) => {
      if (event.key !== 'Enter' || isImeComposing(event)) return;
      enterHeld.current = false;
      settled.current.enterUp = true;
    };
    window.addEventListener('keydown', down, true);
    window.addEventListener('keyup', up, true);
    return () => {
      window.removeEventListener('keydown', down, true);
      window.removeEventListener('keyup', up, true);
    };
  }, []);
  const drop = useCallback((kind: HarnessImproveKind) => {
    setSetAside((was) => {
      if (!was.has(kind)) return was;
      const next = new Set(was);
      next.delete(kind);
      return next;
    });
  }, []);
  // Once a read no longer holds a kind set aside or kept here, the read itself keeps it out.
  useEffect(() => {
    const held = new Set(proposals.map((proposal) => proposal.kind));
    setSetAside((was) => {
      const next = new Set([...was].filter((kind) => held.has(kind) || pending.current.has(kind)));
      return next.size === was.size ? was : next;
    });
  }, [proposals]);

  const notNow = useCallback(
    (proposal: HarnessImproveProposal) => {
      // Not now waits while a Keep writes, as Improve's busy buttons do.
      if (!actions || keeping.current !== null) return;
      const { kind } = proposal;
      setSetAside((was) => new Set(was).add(kind));
      const written = actions.notNow(kind);
      pending.current.set(kind, written);
      written.then(
        () => pending.current.delete(kind),
        () => {
          pending.current.delete(kind);
          drop(kind);
          toast.show(t('harnessFailed'), 'error');
        },
      );
      const undo = () => {
        written
          .then(() => actions.restore(kind))
          .then(
            () => drop(kind),
            () => toast.show(t('harnessFailed'), 'error'),
          );
      };
      toast.show(t('notNowDone', { title: kindTitle(tImprove, kind) }), 'success', { label: t('undo'), onClick: undo });
    },
    [actions, drop, t, tImprove, toast],
  );

  const keep = useCallback(
    (proposal: HarnessImproveProposal) => {
      const ready = settled.current.enterUp && Date.now() >= settled.current.until;
      if (!actions || keeping.current !== null || !ready) return;
      const { kind } = proposal;
      // A press for a proposal already kept or set aside here keeps nothing.
      if (setAsideNow.current.has(kind)) return;
      keeping.current = kind;
      setKeepState((was) => ({ ...was, keeping: kind }));
      const settle = (refusal: { error: HarnessImproveWriteError | null } | null) => {
        keeping.current = null;
        settled.current = { until: Date.now() + KEEP_SETTLE_MS, enterUp: !enterHeld.current };
        setKeepState((was) => {
          const refused = new Map(was.refused);
          if (refusal) refused.set(kind, refusal.error);
          else refused.delete(kind);
          return { keeping: null, refused };
        });
      };
      actions.keep(kind, locale).then(
        (row) => {
          settle(null);
          setSetAside((was) => new Set(was).add(kind));
          const undo = () => {
            actions.undo(row.keepId).then(
              () => drop(kind),
              (error: unknown) => {
                if (harnessImproveWriteError(error) !== 'noteEdited') {
                  toast.show(t('harnessFailed'), 'error');
                  return;
                }
                // Undo removed the index line but left the note the person edited, and says so as Improve does.
                drop(kind);
                toast.show(tImprove('error.noteEdited', { note: row.file }), 'warning');
              },
            );
          };
          toast.show(t('keepDone', { title: kindTitle(tImprove, kind), file: row.file }), 'success', { label: t('undo'), onClick: undo });
        },
        (error: unknown) => settle({ error: harnessImproveWriteError(error) }),
      );
    },
    [actions, drop, locale, t, tImprove, toast],
  );
  return { setAside, notNow: actions ? notNow : undefined, keep: actions ? keep : undefined, keepState };
}

export function ForYouView({ state, reads, nowMs, folderName, onOpen, initialKey = null, onSelect, openFolder, harnessActions }: ForYouViewProps) {
  const t = useTranslations('forYou');
  const tSwitch = useTranslations('vaultSwitch');
  const locale = useLocale();
  const proposals = rowsOf(reads.harness);
  const { setAside, notNow, keep, keepState } = useDecidedHere(proposals, harnessActions);
  const keepOffered = reads.ledger?.keepOffered ?? false;
  const groups = useMemo(() => groupsOfReads(reads, setAside), [reads, setAside]);
  const head = forYouHead(groups, nowMs);
  const notReadSources = (['sessions', 'harness', 'vault'] as const).filter((source) => reads[source].status === 'failed');
  const calm = head.count === 0;

  // A source that could not be read may hold rows, so its line stands alone instead of the calm sentence.
  const notRead = notReadSources.length ? (
    <ul data-testid="for-you-not-read" className="flex flex-col gap-1">
      {notReadSources.map((source) => (
        <li key={source} data-source={source} className="text-body leading-body break-keep text-[color:var(--color-text-secondary)]">
          {t.rich(`notRead.${source}`, {
            place: t(`notReadPlace.${source}`),
            link: (chunks) => (
              <Link {...NOT_READ_DOOR[source]} data-testid="for-you-not-read-door" className={controlClass({ shape: 'link', size: 'lg', tone: 'accent', hoverInk: 'strong' })}>
                {chunks}
              </Link>
            ),
          })}
        </li>
      ))}
    </ul>
  ) : null;

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden break-keep bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        data-testid="for-you"
        data-for-you-state={state === 'ready' ? (calm ? 'calm' : 'rows') : state}
        className="flex min-h-0 min-w-0 flex-1 flex-col text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          frame="panes"
          title={t('title')}
          meta={state === 'ready' ? (
            <span data-testid="for-you-head" className="flex items-center gap-2 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">
              {groups.stopped.length ? <span aria-hidden data-testid="for-you-head-stopped" className="size-2 flex-none rounded-full bg-[color:var(--workshop-watch)]" /> : null}
              {calm ? t(notRead ? 'head.unread' : 'head.none') : headLineOf(t, head, locale)}
            </span>
          ) : null}
        />
        {state === 'ready' ? (
          <ForYouPanes
            groups={groups}
            reads={reads}
            nowMs={nowMs}
            onOpen={onOpen}
            onNotNow={notNow}
            onKeep={keepOffered ? keep : undefined}
            keepState={keepState}
            initialKey={initialKey}
            onSelect={onSelect}
            notRead={notRead}
          />
        ) : (
          <div className="atlas-scroll-quiet flex min-h-0 flex-1 flex-col overflow-y-auto">
            <div className={cn(PAGE_FRAME, PAGE_STAGE_FILL)}>
              {state === 'reading' ? (
                <WaitStage
                  mark="reading"
                  delayed
                  data-testid="for-you-loading"
                  className={PAGE_WAIT_LIFT}
                  title={folderName ? tSwitch('openingNamed', { name: folderName }) : tSwitch('openingUnnamed')}
                />
              ) : (
                <FeatureStage
                  data-testid="for-you-no-folder"
                  art={() => (
                    <div className="flex aspect-[2/1] items-center justify-center text-[color:var(--color-text-tertiary)]">
                      <AtlasIcon name="today" className="size-24" />
                    </div>
                  )}
                  title={t('noFolder')}
                  action={openFolder}
                />
              )}
            </div>
          </div>
        )}
      </main>
    </div>
  );
}

interface PanesProps {
  groups: ForYouGroups;
  reads: ForYouSourceReads;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  onNotNow?: (proposal: HarnessImproveProposal) => void;
  /** Improve's Keep, present only where Improve itself would offer it; else Enter opens Improve. */
  onKeep?: (proposal: HarnessImproveProposal) => void;
  keepState: ForYouKeepState;
  initialKey: { key: string; index: number } | null;
  onSelect?: (selected: { key: string; index: number }) => void;
  notRead: ReactNode;
}

const KEYBOARD_OWNING = 'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="combobox"]';

/** The open item's own scroll area, which holds focus only so the keyboard can scroll it. */
const TEXT_SCROLL = '[data-pane-scroll="text"]';

/**
 * The verb a key press asks for, by the physical key so a Korean input source still moves; none
 * while an input method is composing, since that key is still being typed.
 */
function verbOf(event: KeyboardEvent): 'next' | 'previous' | 'open' | 'notNow' | null {
  if (isImeComposing(event)) return null;
  if (event.key === 'ArrowDown' || event.code === 'KeyJ') return 'next';
  if (event.key === 'ArrowUp' || event.code === 'KeyK') return 'previous';
  // A held Enter or N repeats; only its first press decides.
  if (event.key === 'Enter') return event.repeat ? null : 'open';
  if (event.code === 'KeyN') return event.repeat ? null : 'notNow';
  return null;
}

/**
 * The panes' sizes by the width they share (`@container/for-you`, the window less the rail): the
 * gutter is the title bar's `panes` frame, so the queue's text starts under the folder's name.
 */
const PANE_SIZES = cn(
  '[--for-you-gutter:max(2.5rem,min(4.5rem,calc((100cqw_-_var(--page-max))/2_+_2.5rem)))]',
  '[--for-you-queue:18.75rem] [--for-you-pad:2rem]',
  '@min-[1101px]/for-you:[--for-you-queue:21.25rem] @min-[1101px]/for-you:[--for-you-pad:2.5rem]',
  '@min-[1421px]/for-you:[--for-you-queue:25rem] @min-[1421px]/for-you:[--for-you-pad:3rem]',
  '@min-[2000px]/for-you:[--for-you-queue:30rem] @min-[2000px]/for-you:[--for-you-pad:3.5rem]',
);

/** The queue leaves for as long as its column closes: `--motion-base`, which the panes name. */
const QUEUE_LEAVE_MS = MOTION.base.duration * 1000;

/**
 * The queue on the canvas and the open item on one sheet that fills the rest of the window, both
 * full height. With nothing waiting the queue gives its width to the sheet, which says so.
 */
function ForYouPanes({ groups, reads, nowMs, onOpen, onNotNow, onKeep, keepState, initialKey, onSelect, notRead }: PanesProps) {
  const t = useTranslations('forYou');
  const [shown, setShown] = useState({ stopped: GROUP_PAGE, questions: QUESTIONS_FIRST, harness: GROUP_PAGE });
  const drawn: QueueGroup[] = useMemo(
    () => FOR_YOU_GROUP_ORDER.map((id) => ({ id, rows: groups[id].slice(0, shown[id]), rest: Math.max(0, groups[id].length - shown[id]) })),
    [groups, shown],
  );
  const order = useMemo(() => drawn.flatMap((group) => group.rows), [drawn]);
  const calm = order.length === 0;
  const keys = useMemo(() => order.map(forYouRowKey), [order]);
  const [selected, setSelected] = useState<{ key: string; index: number } | null>(initialKey);
  // A selection whose row went moves to the row now at its place, so the next row is selected.
  const selectedIndex = selected === null ? 0 : keys.indexOf(selected.key) >= 0 ? keys.indexOf(selected.key) : Math.min(selected.index, keys.length - 1);
  const selectedKey = keys[selectedIndex] ?? null;
  const selectedRow = order[selectedIndex] ?? null;
  useEffect(() => {
    if (selectedKey !== null) onSelect?.({ key: selectedKey, index: selectedIndex });
  }, [onSelect, selectedKey, selectedIndex]);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusOnSelect = useRef(false);
  useEffect(() => {
    if (!focusOnSelect.current || selectedKey === null) return;
    focusOnSelect.current = false;
    rootRef.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(selectedKey)}"]`)?.focus();
  }, [selectedKey]);

  const latest = useRef({ keys, selectedIndex, selectedRow, onOpen, onNotNow, onKeep });
  // Before paint: a key pressed as soon as a row is seen acts on that row, not on the list before it.
  useLayoutEffect(() => {
    latest.current = { keys, selectedIndex, selectedRow, onOpen, onNotNow, onKeep };
  });
  // J/K and Up/Down move, Enter keeps a proposal or opens any other row, N sets a proposal aside. No key fires in a field, in an open
  // menu, under a dialog or while an input method is composing.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const verb = verbOf(event);
      if (!verb) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      if (target && (target.isContentEditable || target.closest(KEYBOARD_OWNING))) return;
      if (blockingSurfaceOpen()) return;
      const onPage = target === null || target === document.body || (rootRef.current?.contains(target) ?? false);
      const onRow = target?.closest('[data-row-key]') !== null && target !== null;
      const onText = target?.matches(TEXT_SCROLL) ?? false;
      const { keys: rowKeys, selectedIndex: index, selectedRow: row, onOpen: open, onNotNow: setAside, onKeep: keep } = latest.current;
      if (verb === 'open') {
        // A button's own Enter stays its own; Enter acts from a row or from nowhere in particular.
        if (!row || !(onRow || onText || target === null || target === document.body)) return;
        event.preventDefault();
        if (row.kind === 'harness' && keep) {
          focusOnSelect.current = true;
          keep(row.proposal);
        } else open(row);
        return;
      }
      if (verb === 'notNow') {
        if (row?.kind !== 'harness' || !setAside) return;
        event.preventDefault();
        focusOnSelect.current = true;
        setAside(row.proposal);
        return;
      }
      // J and K move from anywhere outside a field; the arrows only from the page, where they are its
      // own, and never from the open item's text, which they scroll.
      if (((!onPage || onText) && (event.key === 'ArrowDown' || event.key === 'ArrowUp')) || rowKeys.length === 0) return;
      event.preventDefault();
      const next = Math.max(0, Math.min(rowKeys.length - 1, index + (verb === 'next' ? 1 : -1)));
      focusOnSelect.current = true;
      setSelected({ key: rowKeys[next]!, index: next });
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, []);

  const select = (key: string) => setSelected({ key, index: keys.indexOf(key) });
  const { mounted: queueShown } = usePanelPresence(!calm, QUEUE_LEAVE_MS);
  const items = useStageSwap(selectedKey ?? 'calm', selectedRow);
  const running = reads.working?.length ?? 0;
  const privacy = (
    <p data-testid="for-you-privacy" className="text-body leading-body text-[color:var(--color-text-tertiary)]">
      {t('privacy')}
    </p>
  );

  return (
    <div className="@container/for-you flex min-h-0 flex-1 flex-col">
      <div
        ref={rootRef}
        data-testid="for-you-work"
        className={cn(
          PANE_SIZES,
          'grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] transition-[grid-template-columns] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none',
          calm ? 'grid-cols-[0px_minmax(0,1fr)]' : 'grid-cols-[calc(var(--for-you-gutter)_+_var(--for-you-queue))_minmax(0,1fr)]',
        )}
      >
        {queueShown || !calm ? (
          <div
            data-testid="for-you-queue"
            data-toast-wall="left"
            inert={calm || undefined}
            className={cn('min-w-0 overflow-hidden transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none', calm && 'opacity-0')}
          >
            {/* The queue keeps its width while its column closes over it, so no line rewraps on the way out. */}
            <div className="flex h-full w-[calc(var(--for-you-gutter)_+_var(--for-you-queue))] flex-col">
              <PaneScroll className="flex flex-1 scroll-py-8 flex-col pt-5 pl-[calc(var(--for-you-gutter)_-_0.75rem)] *:flex-none">
                {notRead ? <div className="pr-8 pb-7 pl-3">{notRead}</div> : null}
                {drawn.map((group) => (
                  <QueueGroupSection
                    key={group.id}
                    group={group}
                    selectedKey={selectedKey}
                    nowMs={nowMs}
                    onSelect={select}
                    onMore={() => setShown((was) => ({ ...was, [group.id]: was[group.id] + GROUP_PAGE }))}
                  />
                ))}
              </PaneScroll>
              <div className="flex flex-none flex-col gap-2.5 pt-4 pr-8 pb-4.5 pl-[var(--for-you-gutter)]">
                {groups.stopped.length === 0 && running > 0 ? (
                  <p data-testid="for-you-watch" className="flex items-center gap-2.5 text-body leading-body text-[color:var(--color-text-tertiary)]">
                    <AtlasIcon name="agents" className="size-5 flex-none" />
                    {t('watch', { running })}
                  </p>
                ) : null}
                {calm ? null : privacy}
              </div>
            </div>
          </div>
        ) : null}
        <div data-testid="for-you-stage" className="relative col-start-2 min-w-0 overflow-hidden bg-[color:var(--color-elevated)]">
          {items.map((item) => {
            const leaving = item.phase === 'leave';
            return (
              <div
                key={item.key}
                data-stage-phase={item.phase}
                inert={leaving || undefined}
                className={cn(
                  'absolute inset-0',
                  leaving && 'motion-swap-out pointer-events-none',
                  item.phase === 'enter' && 'motion-swap-in',
                  // The calm page arrives with the queue's own leave.
                  item.phase === 'enter' && item.value === null && '[animation-duration:var(--motion-base)]',
                )}
              >
                {item.value ? (
                  <ForYouStage row={item.value} leaving={leaving} nowMs={nowMs} onOpen={onOpen} onNotNow={onNotNow} onKeep={onKeep} keepState={keepState} memoryPath={reads.ledger?.memoryPath ?? null} />
                ) : (
                  <ForYouCalm nowMs={nowMs} working={reads.working} documents={reads.vault.status === 'ready' ? reads.documents : null} ledger={reads.ledger} notRead={notRead} privacy={leaving ? null : privacy} />
                )}
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}
