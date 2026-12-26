import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode, type RefObject } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/acp-session';
import { isTurnOpen, MessagesUnderWay, TalkBox, talkBoxes, underWayOf, useTalkBox } from '@/features/talk-box';
import type { TalkView } from '@/shared/contract/task-asks';
import { useTranscriptFollow } from '@/shared/lib/agent-chat/use-transcript-follow';
import { cn } from '@/shared/lib/cn';
import { createStrayKey } from '@/shared/lib/keyboard/stray-key';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { chatTranscriptMask, ChatTranscriptPane } from '@/shared/ui/agent-dock/chat-transcript-pane';
import { rootFontPx } from '@/shared/ui/tokens/root-font-size';

import { createTalkGroups } from '../../../model/talk/talk-rows';
import { hasSaidMore } from '@/shared/lib/agent-chat/talk/talk-view';
import type { TaskTalk } from '@/shared/lib/agent-chat/talk/task-talk';
import { shownInTalk, TaskAnswer, type TaskAnswerView } from '../answer/TaskAnswer';
import { FOCUS_CLASS } from '../work-classes';
import { COLUMN_CLASS } from './talk-classes';
import { GapClock, TalkGroupRows, useTalkMarkdown } from './TalkGroupRows';
import { TalkSeat } from './TalkSeat';
import { TaskFolder } from './use-shown-command';
import type { TalkOf } from './use-agent-talk';
import { usePinnedWords } from './use-pinned-words';

/** The pinned words and a space under them, in root letters. */
const UNDER_PINNED = 2.75;

/** By terminal, the last answer that was in front of the person. */
const seenAnswers = new Map<string, string>();
const answerOf = ({ stands, turns }: TalkView): string | null => (stands === 'answered' ? (turns.at(-1)?.id ?? null) : null);

const isSomethingMissingAbove = ({ earlier, letGo, hasUnheardPast }: TalkView, isEarlierLost: boolean) => isEarlierLost || (earlier === 0 && (letGo > 0 || hasUnheardPast));

export interface TaskConversationProps {
  of: TalkOf;
  /** Where the task's agent works. */
  folder: string;
  talk: TaskTalk;
  /** The agent's name, as a screen reader hears it. */
  name: string;
  /** `false` while its terminal stands in its place: it keeps where it was. */
  isShown: boolean;
  answer: TaskAnswerView;
  titleRef: RefObject<HTMLHeadingElement | null>;
  /** The changed file that is open, over the words and not over the seat. */
  file: ReactNode;
  focusFile: () => boolean;
  onOpenTerminal: () => void;
  onLeftToEnter: () => void;
  nowMs: number;
}

/** What was said to one agent and what it said and did, over its terminal, with what it does now at the foot. */
export default function TaskConversation({ of, folder, talk: store, name, isShown, answer, titleRef, file, focusFile, onOpenTerminal, onLeftToEnter, nowMs }: TaskConversationProps) {
  const t = useTranslations('workStatus.conversation');
  const chat = useTranslations('acpChat');
  const { talk, isEarlierLost } = useSyncExternalStore(store.subscribe, store.read);
  const [groupsOf] = useState(createTalkGroups);
  const [lines, turns] = [talk?.lines, talk?.turns];
  const groups = useMemo(() => (lines && turns ? groupsOf({ lines, turns }) : []), [groupsOf, lines, turns]);
  const markdown = useTalkMarkdown();
  const [scrollerRef, contentRef, columnRef] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const { jumpVisible, follow, restore, stay, keepPlace } = useTranscriptFollow({ scrollerRef, contentRef, reducedMotion: usePrefersReducedMotion() });
  const { look, pinned } = usePinnedWords(scrollerRef, columnRef, groups, (talk?.earlier ?? 0) > 0 || (talk?.letGo ?? 0) > 0 || talk?.hasUnheardPast === true);

  // Lines that come or go above the reader leave what is read where it is.
  const heightBefore = useRef<number | null>(null);
  useEffect(() => store.hearTopMoves(() => { heightBefore.current = scrollerRef.current?.scrollHeight ?? null; }), [store, scrollerRef]);
  const first = talk?.lines[0]?.id;
  useLayoutEffect(() => {
    if (heightBefore.current === null || !scrollerRef.current) return;
    keepPlace(scrollerRef.current.scrollHeight - heightBefore.current);
    heightBefore.current = null;
  }, [first, keepPlace, scrollerRef]);

  const loadEarlier = useCallback(() => {
    const scroller = scrollerRef.current;
    if (scroller && scroller.clientHeight > 0 && scroller.scrollTop < scroller.clientHeight) void store.loadEarlier();
  }, [store, scrollerRef]);

  const isHere = talk !== null;
  const opened = useRef(false);
  useEffect(() => {
    if (!isHere || !isShown || opened.current) return;
    opened.current = true;
    restore();
    const [scroller, column, now] = [scrollerRef.current, columnRef.current, store.read().talk];
    const answered = now && answerOf(now);
    const last = column?.querySelectorAll<HTMLElement>('[data-testid=talk-words]');
    const words = last?.[last.length - 1];
    // An answer nobody has seen, taller than the view, is read from its first line.
    if (scroller && words && answered && seenAnswers.get(of.terminal) !== answered && words.offsetHeight > scroller.clientHeight) {
      stay();
      scroller.scrollTop += words.getBoundingClientRect().top - scroller.getBoundingClientRect().top - UNDER_PINNED * rootFontPx();
    }
    look();
    loadEarlier();
  }, [isHere, isShown, restore, stay, look, loadEarlier, store, of, scrollerRef, columnRef]);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const box = useTalkBox({ boxKey: of.task, terminal: of.terminal, talk: store, onOpenTerminal, onLeftToEnter });
  const goesOut = box.state.outgoing?.id;
  useEffect(() => {
    if (goesOut) follow();
  }, [goesOut, follow]);
  useEffect(() => {
    if (!isShown) talkBoxes.looked(of.task);
  }, [isShown, of]);
  // Whoever writes goes on at the end, wherever they read before.
  const heldBefore = useRef<TalkView | null>(null);
  useEffect(() => {
    if (heldBefore.current && talk && hasSaidMore(heldBefore.current, talk)) follow();
    heldBefore.current = talk;
  }, [talk, follow]);
  const answered = talk && answerOf(talk);
  useEffect(() => {
    if (isShown && answered) seenAnswers.set(of.terminal, answered);
  }, [isShown, answered, of]);

  const focusTalk = useCallback(() => boxRef.current?.focus({ preventScroll: true }), []);
  const [strayKey] = useState(createStrayKey);
  const focusAfterCard = useCallback(() => {
    strayKey.keyboardMoves();
    focusTalk();
  }, [strayKey, focusTalk]);
  useEffect(() => {
    const focused = document.activeElement;
    // The terminal had the keyboard, or was to get it from the task's row that was pressed, or nothing has it any more.
    const isHandedOn = focused === document.body || focused?.closest('[data-terminal], [data-row-button]') != null;
    if (isShown && isHere && isHandedOn && !focused?.closest('[data-work-talk]')) focusTalk();
  }, [isShown, isHere, focusTalk]);
  const goTo = (id: string) => {
    const [scroller, group] = [scrollerRef.current, columnRef.current?.querySelector<HTMLElement>(`[data-talk-group="${CSS.escape(id)}"]`)];
    if (!scroller || !group) return;
    stay();
    scroller.scrollTop += group.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
  };
  const card = shownInTalk(answer);
  const isAsked = answer.asks.length > 0;
  const queued = new Set(talk && isTurnOpen(talk) ? talk.lines.filter(({ turn, body }) => turn === null && body.kind === 'person').map(({ id }) => id) : []);
  return (
    <div ref={panelRef} data-testid="work-talk" data-work-talk hidden={!isShown} className={cn('absolute inset-0 z-1 min-h-0 flex-col bg-[color:var(--color-canvas)]', isShown && 'flex')}>
      <div className="relative flex min-h-45 flex-1 flex-col">
        <ChatTranscriptPane
          listRef={scrollerRef}
          contentRef={contentRef}
          listTestId="talk-scroller"
          jumpTestId="talk-jump"
          jumpLabel={chat('jumpToLatest')}
          jumpShown={jumpVisible}
          inert={false}
          mask={chatTranscriptMask(false, jumpVisible)}
          logLabel={name}
          onScrolledChange={() => {
            look();
            loadEarlier();
          }}
          onJumpToLatest={follow}
        >
          <div ref={columnRef} className={cn(COLUMN_CLASS, 'flex flex-col gap-8 pb-5 pt-6 [overflow-anchor:none]')}>
            {talk && isSomethingMissingAbove(talk, isEarlierLost) ? <p data-testid="talk-earlier" className="text-body leading-body text-[color:var(--color-text-secondary)]">{t('earlier')}</p> : null}
            <TaskFolder value={folder}><GapClock value={nowMs}>{groups.map((group) => <TalkGroupRows key={group.id} of={of} group={group} isQueued={queued.has(group.id)} markdown={markdown} onPress={stay} />)}</GapClock></TaskFolder>
            {talk ? <MessagesUnderWay box={box} view={talk} /> : null}
          </div>
        </ChatTranscriptPane>
        {pinned ? (
          <div className="absolute inset-x-0 top-0 bg-[color:var(--color-canvas)]">
            <button type="button" data-testid="talk-pinned" onClick={() => goTo(pinned.id)} className={cn(COLUMN_CLASS, 'block h-9 truncate border-b border-[color:var(--color-divider)] text-right text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>{spelledOut(pinned.words)}</button>
          </div>
        ) : null}
        {file ? <div className="absolute inset-0 z-10">{file}</div> : null}
      </div>
      <div className={cn(COLUMN_CLASS, 'flex min-h-0 flex-none shrink flex-col gap-2 pb-4 pt-2')}>
        {isShown ? <TaskAnswer view={answer} terminal={null} focusBelow={focusAfterCard} titleRef={titleRef} focusFile={focusFile} /> : null}
        {talk && (card === null || card === 'late') ? <TaskFolder value={folder}><TalkSeat talk={talk} nowMs={nowMs} isMessageUnderWay={underWayOf(box.state, talk.sending).length > 0} onOpenTerminal={onOpenTerminal} /></TaskFolder> : null}
        {talk ? <TalkBox box={box} view={talk} isAsked={isAsked} inputRef={boxRef} panelRef={panelRef} strayKey={strayKey} /> : null}
      </div>
    </div>
  );
}
