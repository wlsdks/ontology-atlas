import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useId, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { useFocusIntent } from '@/shared/lib/focus-intent/use-focus-intent';
import { useLocale, useTranslations } from 'use-intl';

import type { ChatWaitResponse } from '@/shared/lib/agent-chat/chat-waits';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { harnessImproveWriteError, type HarnessImproveKind, type HarnessImproveProposal, type HarnessImproveWriteError } from '@/shared/lib/harness-improve/tauri-harness-improve';
import type { SettledAnswer } from '@/shared/contract/vault';
import { cn } from '@/shared/lib/cn';
import { blockingSurfaceOpen } from '@/shared/lib/keyboard/use-destination-shortcuts';
import { isImeComposing } from '@/shared/lib/keyboard/ime-composition';
import { useScreenEscape } from '@/shared/lib/overlays/escape-layers';
import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { FOLDED_AWAY, useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { usePageFolds } from '@/shared/lib/navigation/use-page-folds';
import { usePanelPresence } from '@/shared/lib/render-timing/use-presence';
import { MOTION } from '@/shared/motion/tokens';
import { AtlasIcon } from '@/shared/ui/atlas-icon/atlas-icon';
import { controlClass, FeatureStage, PageHeaderBar, useToast, WaitStage } from '@/shared/ui';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { Link } from '@/shared/ui/routing/link';
import { Area } from '@/shared/ui/surfaces/area';
import { PAGE_FRAME, PAGE_STAGE_FILL, PAGE_WAIT_LIFT } from '@/shared/ui/tokens/page-frame';
import type { AnswerTurn } from '@/widgets/agent-talk-panel';

import { answerStageOf, canLetGo, isPaired, isQuestionClosed, isResultHeld, isUnderWay, questionStandingOf, rowMarkOf } from '../model/answer-turn';
import { questionsToMoveTo } from '../model/answered-rows';
import { settledEntries } from '../model/settled-entries';
import { FOR_YOU_GROUP_ORDER, forYouGroups, forYouHead, forYouRowKey, waitAge, type ForYouAskRow, type ForYouCutOffRow, type ForYouGroups, type ForYouHead, type ForYouQuestionRow, type ForYouRow, type RequestChoice } from '../model/for-you-row';
import { cutOffAddress } from '../model/for-you-row-address';
import type { ForYouHarnessActions, ForYouSourceReads, SourceRead } from '../model/use-for-you-sources';
import { usePressGuard, type PressGuard } from '../model/use-press-guard';
import { DENY, REQUEST_ANSWER, type RequestAnswers } from './AskStage';
import { CalmStage, CalmWords } from './calm/CalmStage';
import { SettledList } from './calm/SettledList';
import { SettledStage } from './calm/SettledStage';
import { GROUP_PAGE, QUESTIONS_FIRST, QueueGroupSection, type QueueGroup } from './ForYouQueue';
import { ForYouStage } from './ForYouStage';
import { kindTitle, type ForYouT } from './harness-text';
import { type ForYouKeepState } from './ProposalStage';
import type { ForYouAnswers } from './question/QuestionStage';
import { PaneScroll } from './stage-parts';
import { useStageSwap } from './use-stage-swap';

/** The screen that shows why each source could not be read. */
const NOT_READ_DOOR = {
  sessions: DESTINATION_ADDRESS.workStatus,
  harness: DESTINATION_ADDRESS.architecture,
  vault: DESTINATION_ADDRESS.unverified,
} as const satisfies Record<'sessions' | 'harness' | 'vault', AppAddress>;

export type ForYouState = 'no-folder' | 'reading' | 'ready';

export interface ForYouViewProps {
  state: ForYouState;
  reads: ForYouSourceReads;
  nowMs: number;
  /** The folder's name while it opens. */
  folderName?: string | null;
  /** Opens where the row is decided. */
  onOpen: (row: ForYouRow) => void;
  /** Takes a change without an ending off the list. */
  onDismiss: (row: ForYouCutOffRow) => void;
  /** Answers an agent's open request by its key, once: `chatWaits.respond`. */
  respond: (key: string, choice: RequestChoice) => ChatWaitResponse;
  /** Answers a document's question from its own item, and what became of each answer. */
  answers: ForYouAnswers;
  /** The key to select first, as the page last left it; the first row when it is gone. */
  initialKey?: OpeningRow | null;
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
    head.cutOff ? t('head.part.cutOff', { count: head.cutOff }) : null,
    head.autoPull ? t('head.part.autoPull') : null,
    head.questions ? t('head.part.questions', { count: head.questions }) : null,
    head.kept ? t('head.part.kept', { count: head.kept }) : null,
    head.harness ? t('head.part.harness', { count: head.harness }) : null,
  ].filter((part): part is string => part !== null);
  const [a = '', b = '', c = '', d = '', e = ''] = parts;
  const listed = parts.length === 5 ? t('head.join.five', { a, b, c, d, e }) : parts.length === 4 ? t('head.join.four', { a, b, c, d }) : parts.length === 3 ? t('head.join.three', { a, b, c }) : parts.length === 2 ? t('head.join.two', { a, b }) : parts[0] ?? null;
  const said = [
    head.stopped ? t('head.stopped', { count: head.stopped }) : null,
    listed ? t(head.stopped ? 'head.waitingToo' : 'head.waiting', { parts: listed }) : null,
    !head.stopped && head.longestMs !== null ? t('head.oldest', { age: waitAge(head.longestMs, locale) }) : null,
  ];
  return said.filter(Boolean).join(' · ');
}

const rowsOf = <T,>(read: SourceRead<T>): readonly T[] => (read.status === 'ready' ? read.rows : []);

/** The groups the page draws from the reads, each source in its order, less the proposals set aside and the requests answered here. */
export function groupsOfReads(reads: ForYouSourceReads, setAside: ReadonlySet<HarnessImproveKind> = new Set(), answered: ReadonlySet<string> = new Set()): ForYouGroups {
  const vault = rowsOf(reads.vault);
  return forYouGroups({
    asks: reads.asks.filter((row) => !answered.has(row.key)),
    sessions: rowsOf(reads.sessions),
    kept: vault.flatMap((row) => (row.kind === 'kept' ? [row] : [])),
    questions: vault.flatMap((row) => (row.kind === 'question' ? [row] : [])),
    cutOff: reads.cutOff.status === 'ready' ? reads.cutOff.rows : [],
    pulls: reads.pulls,
    proposals: rowsOf(reads.harness).filter((proposal) => !setAside.has(proposal.kind)),
  });
}

/**
 * Not now and Keep from this page. Not now: the row leaves at once, Improve records it, and a toast
 * offers Undo. Keep: Improve's own Keep runs; once it has written, the row leaves and a toast names
 * the file and offers Undo; a refused Keep wrote nothing, so the row stays with the reason. A
 * proposal stays out until Improve's next read leaves it out, or until Undo brings it back.
 */
function useDecidedHere(proposals: readonly HarnessImproveProposal[], actions: ForYouHarnessActions | undefined, guard: PressGuard) {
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
      if (!actions || keeping.current !== null || !guard.ready()) return;
      const { kind } = proposal;
      // A press for a proposal already kept or set aside here keeps nothing.
      if (setAsideNow.current.has(kind)) return;
      keeping.current = kind;
      setKeepState((was) => ({ ...was, keeping: kind }));
      const settle = (refusal: { error: HarnessImproveWriteError | null } | null) => {
        keeping.current = null;
        guard.settle();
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
    [actions, drop, guard, locale, t, tImprove, toast],
  );
  return { setAside, notNow: actions ? notNow : undefined, keep: actions ? keep : undefined, keepState };
}

/**
 * Allow once and Deny on a request's card: that request's own option goes once, its row leaves and a
 * toast says what was answered, with no Undo. An answer that did not go leaves the row and both
 * buttons. Returns whether the row left.
 */
function useAnsweredHere(asks: readonly ForYouAskRow[], respond: ForYouViewProps['respond'], guard: PressGuard) {
  const t = useTranslations('forYou');
  const card = useTranslations('agentTalk.permission.answered');
  const toast = useToast();
  const [answered, setAnswered] = useState<ReadonlySet<string>>(new Set());
  const [failed, setFailed] = useState<ReadonlySet<string>>(new Set());
  // A request that closed is out of the reads themselves.
  const open = asks.map((row) => row.key);
  const stillOpen = (keys: ReadonlySet<string>) => ([...keys].every((key) => open.includes(key)) ? keys : new Set([...keys].filter((key) => open.includes(key))));
  if (stillOpen(answered) !== answered) setAnswered(stillOpen(answered));
  if (stillOpen(failed) !== failed) setFailed(stillOpen(failed));
  const answer = useCallback(
    (row: ForYouAskRow, choice: RequestChoice): boolean => {
      if (row.answer !== 'here' || !guard.ready()) return false;
      const response = respond(row.key, choice);
      guard.settle();
      if (response === 'failed') {
        setFailed((was) => new Set(was).add(row.key));
        return false;
      }
      setAnswered((was) => new Set(was).add(row.key));
      if (response === 'answeredThere') toast.show(t('answeredThere'), 'info');
      else toast.show(card(choice === 'allow_once' ? 'allow' : 'reject'), 'success');
      return true;
    },
    [card, guard, respond, t, toast],
  );
  return { answered, failed, answer };
}

/** Whether the system did not tell which programs run, which says why no session could be read. */
const isRefused = (read: SourceRead<unknown>) => read.status !== 'pending' && read.refused === true;

export function ForYouView({ state: folderState, reads, nowMs, folderName, onOpen, onDismiss, respond, answers, initialKey = null, onSelect, openFolder, harnessActions }: ForYouViewProps) {
  const t = useTranslations('forYou');
  const tSwitch = useTranslations('vaultSwitch');
  const locale = useLocale();
  const proposals = rowsOf(reads.harness);
  const guard = usePressGuard();
  const { setAside, notNow, keep, keepState } = useDecidedHere(proposals, harnessActions, guard);
  const { answered, failed, answer } = useAnsweredHere(reads.asks, respond, guard);
  const keepOffered = reads.ledger?.keepOffered ?? false;
  const groups = useMemo(() => groupsOfReads(reads, setAside, answered), [reads, setAside, answered]);
  const answeredRow = (row: ForYouRow) => row.kind === 'question' && questionStandingOf(row, answers.turnOf(row)) !== 'asked';
  const head = forYouHead(groups, nowMs, answeredRow);
  const notReadSources = (['sessions', 'harness', 'vault'] as const).filter((source) => {
    const read = reads[source];
    return read.status === 'failed' || (read.status === 'ready' && read.isLate);
  });
  const isLogUnread = reads.cutOff.status === 'failed';
  const calm = head.count === 0;
  const empty = FOR_YOU_GROUP_ORDER.every((id) => groups[id].length === 0);

  // A source still being read may hold rows too, so an empty page waits for it before it says anything.
  const reading = notReadSources.length === 0 && !isLogUnread && (reads.toReview === null || reads.settled === null || (['cutOff', 'sessions', 'harness', 'vault'] as const).some((source) => reads[source].status === 'pending'));
  const leadsToReview = reads.toReview !== null && reads.toReview.kind !== 'none';
  const state = folderState === 'ready' && empty && reading ? 'reading' : folderState;

  // A source that could not be read may hold rows, so its line stands alone instead of the calm sentence.
  const notRead = notReadSources.length || isLogUnread ? (
    <ul data-testid="for-you-not-read" className="flex flex-col gap-1">
      {notReadSources.map((source) => (
        <li key={source} data-source={source} className="text-body leading-body break-keep text-[color:var(--color-text-secondary)]">
          {t.rich(isRefused(reads[source]) ? 'notRead.sessionsRefused' : `notRead.${source}`, {
            place: t(`notReadPlace.${source}`),
            link: (chunks) => (
              <Link {...NOT_READ_DOOR[source]} data-testid="for-you-not-read-door" className={controlClass({ shape: 'link', size: 'lg', tone: 'accent', hoverInk: 'strong' })}>
                {chunks}
              </Link>
            ),
          })}
        </li>
      ))}
      {isLogUnread ? <li data-source="cutOff" className="text-body leading-body break-keep text-[color:var(--color-text-secondary)]">{t('cutOff.notRead')}</li> : null}
    </ul>
  ) : null;

  const folds = usePageFolds();
  const [listSeat, setListSeat] = useState<HTMLElement | null>(null);
  const [isHeadAway, setHeadAway] = useState(false);
  const alarm = head.stopped ? t('head.stopped', { count: head.stopped }) : null;

  return (
    <div className="relative flex min-h-0 flex-1 overflow-hidden break-keep bg-[color:var(--color-canvas)]">
      <main
        id="main"
        tabIndex={-1}
        data-testid="for-you"
        data-for-you-state={state === 'ready' ? (empty ? 'calm' : 'rows') : state}
        className="flex min-h-0 min-w-0 flex-1 flex-col text-[color:var(--color-text-primary)]"
      >
        <PageHeaderBar
          title={t('title')}
          list={state === 'ready' && !empty ? <span ref={setListSeat} className="contents" /> : null}
          onMetaAway={setHeadAway}
          meta={state === 'ready' ? (
            <span data-testid="for-you-head" className="flex items-center gap-2 text-body leading-body tabular-nums text-[color:var(--color-text-tertiary)]">
              {groups.stopped.length ? <span aria-hidden data-testid="for-you-head-stopped" className="size-2 flex-none rounded-full bg-[color:var(--workshop-watch)]" /> : null}
              {!calm ? folds && alarm ? alarm : headLineOf(t, head, locale) : reading || leadsToReview ? null : t(notRead ? 'head.unread' : 'head.none')}
            </span>
          ) : null}
        />
        {state === 'ready' ? (
          <ForYouPanes
            groups={groups}
            reads={reads}
            nowMs={nowMs}
            onOpen={onOpen}
            onDismiss={onDismiss}
            onNotNow={notNow}
            onKeep={keepOffered ? keep : undefined}
            keepState={keepState}
            onAnswer={answer}
            failedAnswers={failed}
            answers={answers}
            isAnsweredRow={answeredRow}
            guard={guard}
            initialKey={initialKey}
            onSelect={onSelect}
            notRead={notRead}
            listSeat={listSeat}
            waiting={head.count}
            alarm={isHeadAway ? alarm : null}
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

/** The row the screen opens on; `toAnswer` when the person pressed Answer to come here, so they can type at once. */
interface OpeningRow { key: string; index: number; toAnswer?: boolean }

interface PanesProps {
  groups: ForYouGroups;
  reads: ForYouSourceReads;
  nowMs: number;
  onOpen: (row: ForYouRow) => void;
  onDismiss: (row: ForYouCutOffRow) => void;
  onNotNow?: (proposal: HarnessImproveProposal) => void;
  /** Improve's Keep, present only where Improve itself would offer it; else Enter opens Improve. */
  onKeep?: (proposal: HarnessImproveProposal) => void;
  keepState: ForYouKeepState;
  /** Answers a request here; says whether its row left. */
  onAnswer: (row: ForYouAskRow, choice: RequestChoice) => boolean;
  failedAnswers: ReadonlySet<string>;
  answers: ForYouAnswers;
  isAnsweredRow: (row: ForYouRow) => boolean;
  guard: PressGuard;
  initialKey: OpeningRow | null;
  onSelect?: (selected: { key: string; index: number }) => void;
  notRead: ReactNode;
  /** In the title bar: where the press that brings the queue stands on a narrow page. */
  listSeat: HTMLElement | null;
  waiting: number;
  /** That an agent has stopped, while the title bar has no room to say it. */
  alarm: string | null;
}

const KEYBOARD_OWNING = 'input, textarea, select, [contenteditable="true"], [role="textbox"], [role="listbox"], [role="option"], [role="menu"], [role="menuitem"], [role="combobox"]';

/** The open item's own scroll area, which holds focus only so the keyboard can scroll it. */
const TEXT_SCROLL = '[data-pane-scroll="text"]';

/** Where the open question is answered, while it takes words. */
const ANSWER_FIELD = '[data-testid="answer-field"]:not([readonly])';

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
 * The panes' sizes by the width they share (`@container/for-you`, the window less the rail). The
 * queue is as wide as Review's list at every width.
 */
const PANE_SIZES = cn(
  '[--for-you-queue:19.75rem] [--for-you-pad:2rem]',
  // Read inside an item, whose height `cqh` measures: 30px in the smallest window, 125px at 1084.
  '[--for-you-top:clamp(1.75rem,calc(23.35cqh_-_7.4rem),8rem)]',
  '@min-[1101px]/for-you:[--for-you-pad:2.5rem] @min-[1421px]/for-you:[--for-you-pad:3rem] @min-[2000px]/for-you:[--for-you-pad:3.5rem]',
);

/** The queue leaves for as long as its column closes: `--motion-base`, which the panes name. */
const QUEUE_LEAVE_MS = MOTION.base.duration * 1000;

/**
 * The queue on the canvas and the open item on one sheet that fills the rest of the window, both
 * full height. With nothing waiting the queue gives its width to the sheet, which says so.
 */
function ForYouPanes({ groups, reads, nowMs, onOpen, onDismiss, onNotNow, onKeep, keepState, onAnswer, failedAnswers, answers, isAnsweredRow, guard, initialKey, onSelect, notRead, listSeat, waiting, alarm }: PanesProps) {
  const t = useTranslations('forYou');
  const list = useFoldedList(true, '[data-row-key], [data-settled-key]');
  const { showContent } = list;
  const queueId = useId();
  // The queue's place while the item stands over it; a new visit starts at the top.
  const [visit] = useState(() => crypto.randomUUID());
  const [shown, setShown] = useState({ stopped: GROUP_PAGE, cutOff: GROUP_PAGE, autoPull: GROUP_PAGE, questions: QUESTIONS_FIRST, kept: QUESTIONS_FIRST, harness: GROUP_PAGE });
  const [selected, setSelected] = useState<{ key: string; index: number } | null>(initialKey);
  // Rows that arrive above the open one in its group never push it out of the queue, and one that holds
  // typed words is never behind "more": quitting asks about them, so they must be found.
  const holdsWords = (row: ForYouRow) => (row.kind === 'question' ? answers.draftOf(row) : row.kind === 'kept' ? answers.kept.draftOf(row) : '').trim() !== '';
  const reach = (id: keyof typeof shown) => Math.max(shown[id], groups[id].findLastIndex((row) => forYouRowKey(row) === selected?.key || holdsWords(row)) + 1);
  const [stopped, cutOff, questions, kept, harness] = [reach('stopped'), reach('cutOff'), reach('questions'), reach('kept'), reach('harness')];
  if (stopped > shown.stopped || cutOff > shown.cutOff || questions > shown.questions || kept > shown.kept || harness > shown.harness) setShown({ ...shown, stopped, cutOff, questions, kept, harness });
  const drawn: QueueGroup[] = useMemo(() => {
    const reached = { stopped, cutOff, autoPull: GROUP_PAGE, questions, kept, harness };
    return FOR_YOU_GROUP_ORDER.map((id) => ({ id, rows: groups[id].slice(0, reached[id]), rest: Math.max(0, groups[id].length - reached[id]) }));
  }, [groups, stopped, cutOff, questions, kept, harness]);
  const order = useMemo(() => drawn.flatMap((group) => group.rows), [drawn]);
  const calm = order.length === 0;
  const keys = useMemo(() => order.map(forYouRowKey), [order]);
  // A selection whose row went moves to the row now at its place, so the next row is selected.
  const selectedIndex = selected === null ? 0 : keys.indexOf(selected.key) >= 0 ? keys.indexOf(selected.key) : Math.min(selected.index, keys.length - 1);
  const selectedKey = keys[selectedIndex] ?? null;
  const selectedRow = order[selectedIndex] ?? null;
  /** With nothing waiting the list holds what was settled; with nothing settled either, the sheet stands alone. */
  const entries = useMemo(() => (calm ? settledEntries(reads.settled ?? [], reads.ledger) : []), [calm, reads.settled, reads.ledger]);
  const hasList = !calm || entries.length > 0;
  const [settledKey, setSettledKey] = useState<string | null>(null);
  const answered = entries.filter((entry) => entry.kind === 'answer');
  const settledEntry = answered.find((entry) => entry.key === settledKey) ?? answered[0] ?? null;
  // The open row is the person's from the moment it is shown: only they, or its own leaving, move off it.
  if (selectedKey !== null && (selected?.key !== selectedKey || selected.index !== selectedIndex)) setSelected({ key: selectedKey, index: selectedIndex });
  useEffect(() => {
    if (selectedKey !== null) onSelect?.({ key: selectedKey, index: selectedIndex });
  }, [onSelect, selectedKey, selectedIndex]);
  const rootRef = useRef<HTMLDivElement>(null);
  const focusRow = (key: string | null) => {
    if (key !== null) rootRef.current?.querySelector<HTMLElement>(`[data-row-key="${CSS.escape(key)}"]`)?.focus();
  };
  const focusOnSelect = useRef(false);
  useEffect(() => {
    if (!focusOnSelect.current || selectedKey === null) return;
    focusOnSelect.current = false;
    focusRow(selectedKey);
  }, [selectedKey]);

  // An item the person did not go to is under their hand all the same: a press meant for what was there answers nothing.
  // So is one where Discard has come to stand in Record's place.
  const discards = selectedRow?.kind === 'question' && selectedRow.gone === 'words' && isQuestionClosed(selectedRow, answers.turnOf(selectedRow));
  const underHand = useRef({ key: selectedKey, discards });
  const wentTo = useRef<string | null>(null);
  useLayoutEffect(() => {
    const was = underHand.current;
    if (was.key === selectedKey ? discards && !was.discards : wentTo.current !== selectedKey) guard.settle();
    underHand.current = { key: selectedKey, discards };
    wentTo.current = null;
  }, [guard, selectedKey, discards]);
  const select = useCallback((key: string, index: number) => {
    wentTo.current = key;
    setSelected({ key, index });
  }, []);
  const toast = useToast();
  const { onMoveOn, onDone } = answers;
  /** Next item, by its button or its key. */
  const selectNext = () => {
    const next = selectedIndex + 1;
    if (keys[next] === undefined) return;
    if (selectedRow?.kind === 'question') onMoveOn(selectedRow);
    focusOnSelect.current = true;
    select(keys[next], next);
  };
  const lastTurn = selectedRow?.kind === 'question' && selectedIndex === keys.length - 1 ? answers.turnOf(selectedRow) : null;
  /** Done, by its button or J: the last row's result goes at once, and the row above it opens. */
  const finishLast = selectedRow?.kind === 'question' && selectedIndex === keys.length - 1 && isResultHeld(selectedRow, lastTurn) && (lastTurn === null || canLetGo(lastTurn)) ? () => {
    // The row above may hold a result too, with its Done under the same press.
    if (!guard.ready()) return;
    guard.settle();
    const above = selectedIndex - 1;
    onDone(selectedRow);
    if (keys[above] === undefined) {
      // Still asked by its document, the question stays as a row; else the page has nothing left.
      focusRow(selectedKey);
      return;
    }
    focusOnSelect.current = true;
    select(keys[above], above);
  } : null;

  const focusInStage = (selector: string) => rootRef.current?.querySelector<HTMLElement>(`[data-stage-phase]:not([data-stage-phase="leave"]) ${selector}`)?.focus();
  // Enter pressed while Rust still reads the command does what it would have done once the read lands.
  const enterWaits = useRef<string | null>(null);
  useLayoutEffect(() => {
    if (enterWaits.current === null) return;
    const row = enterWaits.current === selectedKey && selectedRow?.kind === 'ask' ? selectedRow : null;
    if (row?.answer === 'reading') return;
    enterWaits.current = null;
    if (row?.answer === 'here') focusInStage(DENY);
    else if (row) onOpen(row);
  }, [selectedKey, selectedRow, onOpen]);

  const intent = useFocusIntent();
  /** Moves the cursor to the end of the open question's answer; a sent one takes none. */
  const focusAnswer = () => {
    const field = rootRef.current?.querySelector<HTMLTextAreaElement>(`[data-stage-phase]:not([data-stage-phase="leave"]) ${ANSWER_FIELD}`);
    field?.focus({ preventScroll: true });
    field?.setSelectionRange(field.value.length, field.value.length);
  };
  /** The next item opens with the cursor in its answer, not on its row. */
  const answerOnSelect = useRef(initialKey?.toAnswer ?? false);
  useEffect(() => {
    if (!answerOnSelect.current) return;
    answerOnSelect.current = false;
    // The pane is laid out again once its width is known, so the cursor waits for the field that stays.
    intent.step(() => {
      focusAnswer();
      return true;
    });
  }, [intent, selectedKey]);
  /** J, K and the arrows in the list of what was settled: the answer beside the open one. */
  const stepSettled = (by: 1 | -1) => {
    const next = answered[answered.findIndex((entry) => entry.key === settledEntry?.key) + by];
    if (next === undefined) return;
    setSettledKey(next.key);
    rootRef.current?.querySelector<HTMLElement>(`[data-settled-key="${CSS.escape(next.key)}"]`)?.focus();
  };
  const latest = useRef({ keys, selectedIndex, selectedRow, selectNext, finishLast, onOpen, onDismiss, onNotNow, onKeep, openDocument: answers.onOpenDocument, stepSettled });
  // Before paint: a key pressed as soon as a row is seen acts on that row, not on the list before it.
  useLayoutEffect(() => {
    latest.current = { keys, selectedIndex, selectedRow, selectNext, finishLast, onOpen, onDismiss, onNotNow, onKeep, openDocument: answers.onOpenDocument, stepSettled };
  });
  // J/K and Up/Down move, N sets a proposal aside or takes a change without an ending off the list. Enter keeps a proposal, focuses Deny on a request
  // answered here, puts the cursor in a question's answer and opens any other row. No key fires in a
  // field, in an open menu, under a dialog or while an input method is composing.
  useLayoutEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.defaultPrevented || event.metaKey || event.ctrlKey || event.altKey) return;
      const target = event.target instanceof HTMLElement ? event.target : null;
      // A click on a row leaves the focus on the page's own `main`, since WebKit gives a clicked button
      // none; arriving on the page leaves it on the page's title.
      const nowhere = target === null || target === document.body || target.matches('main, [data-page-title]');
      const onAnswerButton = target?.closest(REQUEST_ANSWER) != null;
      // A held Enter presses a focused button again and again.
      if (onAnswerButton && event.key === 'Enter' && event.repeat && !isImeComposing(event)) event.preventDefault();
      const verb = verbOf(event);
      if (!verb) return;
      if (target && (target.isContentEditable || target.closest(KEYBOARD_OWNING))) return;
      if (blockingSurfaceOpen()) return;
      const onPage = nowhere || (rootRef.current?.contains(target) ?? false);
      const onRow = target?.closest('[data-row-key]') !== null && target !== null;
      const onText = target?.matches(TEXT_SCROLL) ?? false;
      // On a narrow page the queue may cover the open item: a key brings it before it decides anything there.
      if ((verb === 'open' || verb === 'notNow') && onRow && rootRef.current?.querySelector<HTMLElement>('[data-testid="for-you-stage"]')?.offsetParent === null) {
        event.preventDefault();
        showContent();
        return;
      }
      const { keys: rowKeys, selectedIndex: index, selectedRow: row, selectNext: goNext, finishLast: finish, onOpen: open, onDismiss: dismiss, onNotNow: setAside, onKeep: keep, openDocument, stepSettled: settledBy } = latest.current;
      if (verb === 'open') {
        // A button's own Enter stays its own; Enter acts from a row or from nowhere in particular.
        if (!row || !(onRow || onText || nowhere)) return;
        event.preventDefault();
        if (!guard.ready()) return;
        if (row.kind === 'ask' && row.answer === 'here') focusInStage(DENY);
        else if (row.kind === 'ask' && row.answer === 'reading') enterWaits.current = forYouRowKey(row);
        // An answered question holds nothing to type in or open: its item already shows what became of it.
        else if (row.kind === 'question') {
          if (row.document !== null || row.asSent || row.left) focusAnswer();
          else openDocument(row);
        }
        // A kept document takes its answer here; one that could not be read is opened.
        else if (row.kind === 'kept' && row.document !== null) focusAnswer();
        else if (row.kind === 'harness' && keep) {
          focusOnSelect.current = true;
          keep(row.proposal);
        } else if (row.kind === 'cutOff' && cutOffAddress(row) === null) {
          focusOnSelect.current = true;
          dismiss(row);
        } else open(row);
        return;
      }
      if (verb === 'notNow') {
        if (row?.kind === 'cutOff') {
          event.preventDefault();
          if (!guard.ready()) return;
          focusOnSelect.current = true;
          dismiss(row);
          return;
        }
        if (row?.kind !== 'harness' || !setAside) return;
        event.preventDefault();
        focusOnSelect.current = true;
        setAside(row.proposal);
        return;
      }
      // J and K move from anywhere outside a field; the arrows only from the page, where they are its
      // own, and never from the open item's text, which they scroll.
      if (((!onPage || onText) && (event.key === 'ArrowDown' || event.key === 'ArrowUp'))) return;
      event.preventDefault();
      if (rowKeys.length === 0) return settledBy(verb === 'next' ? 1 : -1);
      if (verb === 'next') {
        // J alone, pressed anew: an arrow or a held key runs to the last row and must clear nothing there.
        if (finish && event.code === 'KeyJ' && !event.repeat) finish();
        else goNext();
        return;
      }
      const previous = Math.max(0, index - 1);
      focusOnSelect.current = true;
      select(rowKeys[previous]!, previous);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [guard, select, showContent]);

  // Esc leaves Allow and Deny for the row.
  useScreenEscape(true, (event) => {
    if (!(event.target instanceof Element) || !event.target.closest(REQUEST_ANSWER)) return false;
    focusRow(selectedKey);
    return true;
  });

  const go = (key: string | undefined, index = key === undefined ? -1 : keys.indexOf(key)) => {
    if (key === undefined) return;
    focusOnSelect.current = true;
    select(key, index);
  };
  const question = {
    answers,
    onLeaveField: () => focusRow(selectedKey),
    onNext: selectedIndex < keys.length - 1 ? selectNext : null,
    onDone: finishLast,
    onDiscard: () => {
      if (selectedRow?.kind !== 'question' || !guard.ready()) return;
      guard.settle();
      const turn = answers.turnOf(selectedRow);
      const stays = turn !== null && isResultHeld(selectedRow, turn);
      const text = answers.draftOf(selectedRow);
      answers.onDiscard(selectedRow);
      if (text.trim() !== '') {
        const restore = () => {
          answers.onRestore(selectedRow, text);
          go(forYouRowKey(selectedRow), selectedIndex);
        };
        toast.show(t('answer.discarded'), 'success', { label: t('undo'), onClick: restore }, { description: selectedRow.statement });
      }
      if (stays) return focusRow(selectedKey);
      if (turn) onDone(selectedRow);
      focusOnSelect.current = true;
    },
    movesOf: (row: ForYouQuestionRow) => questionsToMoveTo(row, groups.questions, (to) => {
      const turn = answers.turnOf(to);
      return !isUnderWay(turn) && !isPaired(answerStageOf(turn)) && answers.draftOf(to).trim() === '';
    }),
    onMove: (to: ForYouQuestionRow) => {
      if (selectedRow?.kind !== 'question' || !guard.ready()) return;
      guard.settle();
      const turn = answers.turnOf(selectedRow);
      answers.onMove(selectedRow, to);
      if (turn && !isResultHeld(selectedRow, turn)) onDone(selectedRow);
      answerOnSelect.current = true;
      const key = forYouRowKey(to);
      select(key, keys.indexOf(key));
    },
    onSeeRequest: (turn: AnswerTurn) => {
      const request = turn.waitKey === null ? undefined : `ask:${turn.waitKey}`;
      return request !== undefined && keys.includes(request) ? () => go(request) : null;
    },
  };
  const { mounted: queueShown } = usePanelPresence(hasList, QUEUE_LEAVE_MS);
  const items = useStageSwap<ForYouRow | SettledAnswer | null>(selectedKey ?? settledEntry?.key ?? 'calm', selectedRow ?? settledEntry?.answer ?? null);
  const requests: RequestAnswers = {
    onAnswer: (row, choice) => {
      if (onAnswer(row, choice)) focusOnSelect.current = true;
    },
    failed: failedAnswers,
  };
  const running = reads.working?.length ?? 0;

  return (
    <div className="@container/for-you flex min-h-0 flex-1 flex-col">
      {listSeat ? createPortal(<PageListButton list={list} controls={queueId} name="waiting" count={waiting} alarm={selectedRow !== null && groups.stopped.some((row) => forYouRowKey(row) === selectedKey) ? null : alarm} />, listSeat) : null}
      {/* The title bar has the press for what waits; with nothing waiting a narrow page brings what was settled from here. */}
      {calm && hasList ? <div className="flex h-10 flex-none items-center px-6 @fold/page:hidden"><PageListButton list={list} controls={queueId} name="settled" count={entries.length} /></div> : null}
      <div
        ref={rootRef}
        data-testid="for-you-work"
        className={cn(
          PANE_SIZES,
          'grid min-h-0 flex-1 grid-rows-[minmax(0,1fr)] transition-[grid-template-columns] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none',
          hasList ? 'grid-cols-[var(--for-you-queue)_minmax(0,1fr)]' : 'grid-cols-[0px_minmax(0,1fr)]',
          '@max-fold/page:grid-cols-[minmax(0,1fr)] @max-fold/page:transition-none',
        )}
      >
        {queueShown || hasList ? (
          <div
            id={queueId}
            data-testid="for-you-queue"
            onClickCapture={list.onClickCapture}
            data-toast-wall="left"
            inert={!hasList || undefined}
            className={cn('min-w-0 overflow-hidden transition-opacity duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none', !hasList && 'opacity-0', (!hasList || !list.isShown) && FOLDED_AWAY)}
          >
            {/* The queue keeps its width while its column closes over it, so no line rewraps on the way out. */}
            <div className="flex h-full w-[var(--for-you-queue)] flex-col @max-fold/page:w-full">
              <PaneScroll scrollKey={`for-you:queue:${visit}`} className="flex flex-1 scroll-py-8 flex-col px-2 pt-3 *:flex-none @max-fold/page:px-7">
                {settledEntry ? <div className="px-3 pt-1 pb-6"><CalmWords size="head" toReview={reads.toReview} notRead={notRead} /></div> : notRead && !calm ? <div className="px-3 pb-5">{notRead}</div> : null}
                {calm && entries.length ? <SettledList entries={entries} chosen={settledEntry?.key ?? null} onChoose={setSettledKey} /> : null}
                {drawn.map((group) => (
                  <QueueGroupSection
                    key={group.id}
                    group={group}
                    selectedKey={selectedKey}
                    nowMs={nowMs}
                    markOf={(row) => (row.kind === 'kept' ? (answers.kept.landedOf(row) ? 'written' : answers.kept.draftOf(row).trim() === '' ? null : 'draft') : rowMarkOf(answers.turnOf(row), answers.draftOf(row)))}
                    answeredOn={(row) => answers.kept.landedOf(row)?.question ?? null}
                    answered={groups[group.id].filter(isAnsweredRow).length}
                    toCheck={groups[group.id].some((row) => row.kind === 'question' && questionStandingOf(row, answers.turnOf(row)) === 'check')}
                    onSelect={(key) => select(key, keys.indexOf(key))}
                    onMore={() => setShown((was) => ({ ...was, [group.id]: was[group.id] + GROUP_PAGE }))}
                  />
                ))}
              </PaneScroll>
              {groups.stopped.length === 0 && running > 0 ? (
                <p data-testid="for-you-watch" className="flex flex-none items-center gap-2.5 px-5 pt-4 pb-4.5 text-body leading-body text-[color:var(--color-text-tertiary)]">
                  <AtlasIcon name="agents" className="size-5 flex-none" />
                  {t('watch', { running })}
                </p>
              ) : null}
            </div>
          </div>
        ) : null}
        <Area
          left="fold"
          right="sheet"
          data-testid="for-you-stage"
          className={cn(
            'relative col-start-2 transition-[background-color] duration-[var(--motion-base)] ease-[var(--motion-ease)] motion-reduce:transition-none @max-fold/page:col-start-1',
            // With no list beside it the calm page is the page itself, so it lies on the sheet.
            hasList ? cn(calm && '@max-fold/page:mt-0', list.isShown && FOLDED_AWAY) : 'bg-transparent',
          )}
        >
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
                {item.value && 'stamp' in item.value ? (
                  <SettledStage answer={item.value} settled={reads.settled ?? []} />
                ) : item.value ? (
                  <ForYouStage row={item.value} leaving={leaving} nowMs={nowMs} onOpen={onOpen} onDismiss={onDismiss} onNotNow={onNotNow} onKeep={onKeep} keepState={keepState} requests={requests} question={question} memoryPath={reads.ledger?.memoryPath ?? null} />
                ) : (
                  <CalmStage working={reads.working} toReview={reads.toReview} notRead={notRead} />
                )}
              </div>
            );
          })}
        </Area>
      </div>
    </div>
  );
}
