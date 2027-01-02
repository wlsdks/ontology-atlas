import { useCallback, useContext, useEffect, useLayoutEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { spelledOut } from '@/features/agent-talk';
import { isTurnOpen } from '@/features/talk-box';
import type { TalkView } from '@/shared/contract/task-asks';
import type { TaskTalk } from '@/shared/lib/agent-chat/talk/task-talk';
import { hasSaidMore } from '@/shared/lib/agent-chat/talk/talk-view';
import { useTranscriptFollow } from '@/shared/lib/agent-chat/use-transcript-follow';
import { cn } from '@/shared/lib/cn';
import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { chatTranscriptMask, ChatTranscriptPane } from '@/shared/ui/agent-dock/chat-transcript-pane';
import { WordsOnShow } from '@/shared/ui/agent-dock/words-on-show';
import { rootFontPx } from '@/shared/ui/tokens/root-font-size';

import { createTalkGroups } from '../../../model/talk/talk-rows';
import { FOCUS_CLASS } from '../work-classes';
import { COLUMN_CLASS } from './talk-classes';
import { EndLines } from './LeftOpen';
import { GapClock } from './gap-clock';
import { useMissingKeys } from './past-talk';
import type { Doing } from './StepRows';
import { TaskInTalkContext } from './task-in-talk';
import { useTalkMarkdown } from './AgentWords';
import { TalkGroupRows } from './TalkGroupRows';
import { standsInTheMiddle, type TalkOf } from './use-agent-talk';
import { usePinnedWords } from './use-pinned-words';
import { TaskFolder } from './use-shown-command';

/** The pinned words and a space under them, in root letters. */
const UNDER_PINNED = 2.75;

/** By terminal, the last answer that was in front of the person. */
const seenAnswers = new Map<string, string>();
const answerOf = ({ stands, turns }: TalkView): string | null => (stands === 'answered' ? (turns.at(-1)?.id ?? null) : null);

const isSomethingMissingAbove = ({ earlier, letGo, hasUnheardPast }: TalkView, isEarlierLost: boolean) => isEarlierLost || (earlier === 0 && (letGo > 0 || hasUnheardPast));

const topIn = (scroller: HTMLElement, group: HTMLElement) => group.getBoundingClientRect().top - scroller.getBoundingClientRect().top;
/** The first part of the talk in sight, and where it stands. */
function readIn(scroller: HTMLElement, column: HTMLElement | null) {
  const { top } = scroller.getBoundingClientRect();
  const group = [...(column?.querySelectorAll<HTMLElement>('[data-talk-group]') ?? [])].find((one) => one.getBoundingClientRect().bottom > top);
  return group ? { group, at: topIn(scroller, group) } : null;
}

const doingOf = ({ stands }: TalkView): Doing => (stands === 'works' ? 'works' : stands === 'asks' || stands === 'asks-elsewhere' ? 'waits' : null);

export interface TalkWordsProps {
  of: TalkOf;
  /** Where the task's agent works. */
  folder: string;
  talk: TaskTalk;
  /** The agent's name, as a screen reader hears it. */
  name: string;
  /** `false` while its terminal stands in its place: it keeps where it was. */
  isShown: boolean;
  /** The changed file that is open, over the words. */
  file?: ReactNode;
  nowMs: number;
  /** The message that goes out now: each new one takes the reader to the end. */
  goesOut?: string;
  /** What stands under the last words. `isAnswered`: they are an answer with its end under it. */
  children?: (isAnswered: boolean) => ReactNode;
}

/** How far above its end the conversation that left the middle last was read. */
let leftAt: { task: string; fromEnd: number } | null = null;

/** What was said to one agent and what it said and did, read from its end up. */
export function TalkWords({ of, folder, talk: store, name, isShown, file, nowMs, goesOut, children }: TalkWordsProps) {
  const t = useTranslations('workStatus.conversation');
  const missing = useMissingKeys();
  const chat = useTranslations('agentTalk');
  const { talk, isEarlierLost, isStandIn = false } = useSyncExternalStore(store.subscribe, store.read);
  const [groupsOf] = useState(createTalkGroups);
  const [lines, turns] = [talk?.lines, talk?.turns];
  const groups = useMemo(() => (lines && turns ? groupsOf({ lines, turns }) : []), [groupsOf, lines, turns]);
  const markdown = useTalkMarkdown();
  const isOnShow = useContext(WordsOnShow) && isShown && !file;
  const [scrollerRef, contentRef, columnRef] = [useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null), useRef<HTMLDivElement>(null)];
  const { jumpVisible, follow, restore, stay, keepPlace } = useTranscriptFollow({ scrollerRef, contentRef, reducedMotion: usePrefersReducedMotion() });
  const { look, pinned } = usePinnedWords(scrollerRef, columnRef, groups, (talk?.earlier ?? 0) > 0 || (talk?.letGo ?? 0) > 0 || talk?.hasUnheardPast === true);

  // Lines that come or go above the reader leave what is read where it is.
  const placeBefore = useRef<{ height: number; top: number; read: { group: HTMLElement; at: number } | null } | null>(null);
  useEffect(() => store.hearTopMoves(() => {
    const scroller = scrollerRef.current;
    placeBefore.current = scroller && { height: scroller.scrollHeight, top: scroller.scrollTop, read: readIn(scroller, columnRef.current) };
  }), [store, scrollerRef, columnRef]);
  const first = talk?.lines[0]?.id;
  useLayoutEffect(() => {
    const [before, scroller] = [placeBefore.current, scrollerRef.current];
    if (before === null || !scroller) return;
    placeBefore.current = null;
    // What is read says itself how far it went: the height also changes under it.
    if (before.read?.group.isConnected) return keepPlace(topIn(scroller, before.read.group) - before.read.at);
    // Where every line became another one the box fell back to its top.
    const moved = scroller.scrollTop - before.top;
    keepPlace(scroller.scrollHeight - before.height - moved);
  }, [first, isStandIn, keepPlace, scrollerRef]);

  const loadEarlier = useCallback(() => {
    const scroller = scrollerRef.current;
    if (scroller && scroller.clientHeight > 0 && scroller.scrollTop < scroller.clientHeight) void store.loadEarlier();
  }, [store, scrollerRef]);

  useLayoutEffect(() => {
    const scroller = scrollerRef.current;
    if (!isShown || !scroller) return;
    const leave = standsInTheMiddle({ of, talk: store });
    return () => {
      leave();
      leftAt = { task: of.task, fromEnd: scroller.scrollHeight - scroller.clientHeight - scroller.scrollTop };
    };
  }, [isShown, of, store, scrollerRef]);
  const isHere = talk !== null;
  const opened = useRef(false);
  useEffect(() => {
    if (!isHere || !isShown || opened.current) return;
    opened.current = true;
    restore();
    const [scroller, column, now] = [scrollerRef.current, columnRef.current, store.read().talk];
    // It stood in the middle already, and goes on from where it was read.
    if (isStandIn) {
      if (scroller && leftAt?.task === of.task && leftAt.fromEnd > 1) {
        stay();
        scroller.scrollTop -= leftAt.fromEnd;
      }
      return look();
    }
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
  }, [isHere, isShown, isStandIn, restore, stay, look, loadEarlier, store, of, scrollerRef, columnRef]);
  useEffect(() => {
    if (goesOut) follow();
  }, [goesOut, follow]);
  // Whoever writes goes on at the end, wherever they read before.
  const heldBefore = useRef<{ talk: TalkView | null; isStandIn: boolean }>({ talk: null, isStandIn });
  useEffect(() => {
    const before = heldBefore.current;
    // The record of the agent that opened again may hold other lines, none of them just said.
    if (before.talk && talk && before.isStandIn === isStandIn && hasSaidMore(before.talk, talk)) follow();
    heldBefore.current = { talk, isStandIn };
  }, [talk, isStandIn, follow]);
  const answered = talk && answerOf(talk);
  useEffect(() => {
    if (isShown && answered) seenAnswers.set(of.terminal, answered);
  }, [isShown, answered, of]);

  const goTo = (id: string) => {
    const [scroller, group] = [scrollerRef.current, columnRef.current?.querySelector<HTMLElement>(`[data-talk-group="${CSS.escape(id)}"]`)];
    if (!scroller || !group) return;
    stay();
    scroller.scrollTop += group.getBoundingClientRect().top - scroller.getBoundingClientRect().top - 12;
  };
  const queued = new Set(talk && isTurnOpen(talk) ? talk.lines.filter(({ turn, body }) => turn === null && body.kind === 'person').map(({ id }) => id) : []);
  const atWork = groups.findLast(({ isOpen }) => isOpen);
  const doing = talk ? doingOf(talk) : null;
  const newest = groups.at(-1);
  const waitsSince = talk && doing === 'waits' ? (talk.asks[0]?.askedAt ?? null) : null;
  const { end, checks } = useContext(TaskInTalkContext);
  const lastReport = end?.came.told.kind === 'report' ? groups.findLast(({ rows }) => rows.some((row) => row.kind === 'words' && row.told !== undefined)) : undefined;
  // What a report would have said is missing stands under the words that were said instead.
  const endWithoutReport = end && lastReport === undefined && doing === null ? end : null;
  return (
    <div className="relative flex min-h-45 flex-[1_1_0px] flex-col">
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
        <div ref={columnRef} className={cn(COLUMN_CLASS, 'flex flex-col gap-8 mt-auto pb-3 pt-6.5 [overflow-anchor:none]')}>
          {talk && isSomethingMissingAbove(talk, isEarlierLost) ? <p data-testid="talk-earlier" className="text-body leading-body text-[color:var(--color-text-secondary)]">{t(missing.earlier)}</p> : null}
          <WordsOnShow value={isOnShow}><TaskFolder value={folder}><GapClock value={nowMs}>{groups.map((group) => <TalkGroupRows key={group.id} of={of} group={group} isNewest={group === newest} checks={checks} taskEnd={group === lastReport ? end : null} waitsSince={group === atWork ? waitsSince : null} doing={group === atWork ? doing : null} isQueued={queued.has(group.id)} markdown={markdown} onPress={stay} />)}</GapClock></TaskFolder></WordsOnShow>
          {endWithoutReport ? <EndLines end={endWithoutReport} isNewest /> : null}
          {children?.(newest?.answer != null && newest.end !== null)}
        </div>
      </ChatTranscriptPane>
      {pinned ? (
        <div className="absolute inset-x-0 top-0 z-2 border-b border-[color:var(--color-divider)] bg-[color:var(--color-elevated)]">
          <button type="button" data-testid="talk-pinned" onClick={() => goTo(pinned.id)} className={cn(COLUMN_CLASS, 'block h-9 truncate text-left text-body leading-body text-[color:var(--color-text-secondary)] transition-colors hover:text-[color:var(--color-text-primary)]', FOCUS_CLASS)}>{spelledOut(pinned.words)}</button>
        </div>
      ) : null}
      {file ? <div className="pointer-events-none absolute inset-0 z-10">{file}</div> : null}
    </div>
  );
}
