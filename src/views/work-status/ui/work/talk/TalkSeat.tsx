import { useState, type ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { TURN_SILENCE_LIMIT_MS } from '@/features/agent-talk';
import type { OpenAsk, TalkView } from '@/shared/contract/task-asks';
import { cn } from '@/shared/lib/cn';
import { useClockTime } from '@/shared/lib/locale-text/use-clock-time';
import { useTimeout } from '@/shared/lib/scheduling/use-timeout';
import { stepAgeOf } from '@/shared/lib/work-status/signals/step-age';
import { Button } from '@/shared/ui';

import { seatOf, silentFrom, type FailureHelp, type TalkSeat as Seat } from '../../../model/talk/talk-seat';
import { metLimitOf } from '../../../model/talk/row-standing';
import { AskedThing, type RowGlyph, StateGlyph, useAgeWords, useTitleOf } from '@/widgets/work-monitor';
import { TalkLimit } from '../limit/TalkLimit';
import { Figures } from './Figures';
import { RunningAge } from './StepRows';
import type { TalkOf } from './use-agent-talk';
import { useShownCommand } from './use-shown-command';
import { TALK_CARD_CLASS } from './talk-classes';

const TERTIARY = 'text-[color:var(--color-text-tertiary)]';
/** How long a question that can be answered here may stand without its card. */
const CARD_COMES_MS = 1_000;

/** One line and what stands at its right end, which goes below where the column is too narrow for both. */
export function StateLine({ glyph, hasButton = false, isBoxed = false, end, children }: { glyph: RowGlyph; hasButton?: boolean; /** In a card of its own; else it begins and ends with the words above it. */ isBoxed?: boolean; end?: ReactNode; children: ReactNode }) {
  return (
    <div data-testid="talk-state-line" className={cn('flex min-h-10 flex-wrap items-center gap-x-2 py-1 text-body leading-body text-[color:var(--color-text-primary)] @sm:flex-nowrap', isBoxed && 'pl-[var(--card-pad)]', isBoxed && (hasButton ? 'pr-2' : 'pr-[var(--card-pad)]'))}>
      <span className="flex w-5 flex-none"><StateGlyph glyph={glyph} /></span>
      <div className="flex min-w-0 flex-1 basis-[calc(100%-2rem)] items-baseline gap-x-2 @sm:basis-0">{children}</div>
      {end ? <div className={cn('flex min-w-14 flex-none items-center justify-end gap-2 tabular-nums max-@sm:ml-auto', TERTIARY)}>{end}</div> : null}
    </div>
  );
}

/** What only the terminal can answer: the asked thing without its answers. */
function AskedThere({ ask, open }: { ask: OpenAsk | null; open: ReactNode }) {
  const t = useTranslations('workStatus.conversation');
  const title = useTitleOf();
  // Its card comes by a way of its own, a moment before or after.
  const [isLate, setIsLate] = useState(false);
  const isAwaited = ask?.answerable === 'here' && !isLate;
  useTimeout(() => setIsLate(true), isAwaited ? { after: CARD_COMES_MS } : null);
  if (isAwaited) return <div className="min-h-10" />;
  if (ask === null || ask.what.kind === 'choice') return <StateLine glyph="waits" isBoxed hasButton end={open}>{ask === null ? t('inTerminal') : title(ask)}</StateLine>;
  return (
    <>
      <StateLine glyph="waits" isBoxed hasButton end={open}>{title(ask)}</StateLine>
      <div tabIndex={0} role="region" aria-label={title(ask)} data-testid="talk-asked-there" className="atlas-scroll-quiet max-h-80 min-h-0 overflow-y-auto px-[var(--card-pad)] pb-3"><AskedThing what={ask.what} /></div>
    </>
  );
}

function useHelpWords(): (help: FailureHelp) => string {
  const t = useTranslations('workStatus.conversation');
  const chat = useTranslations('agentTalk');
  const words = { usageLimit: chat('trouble.limit.title'), signIn: t('signInAgain'), payment: t('checkPayment'), tooLong: t('tooLong') };
  return (help) => words[help];
}

function SeatLine({ seat, nowMs, open }: { seat: Exclude<Seat, null>; nowMs: number; open: ReactNode }) {
  const t = useTranslations('workStatus.conversation');
  const ofScreen = useTranslations('workStatus');
  const clock = useClockTime(nowMs);
  const ageWords = useAgeWords();
  const helpWords = useHelpWords();
  const shownOf = useShownCommand();
  switch (seat.is) {
    case 'step': {
      const { shown, whole } = shownOf(seat.about);
      return (
        <StateLine glyph="works" end={seat.startedAtMs === null ? null : <RunningAge key={seat.startedAtMs} sinceMs={seat.startedAtMs} />}>
          <span title={whole} data-testid="talk-running" className="min-w-0 truncate pl-1 font-terminal text-terminal leading-terminal [font-variant-ligatures:none]">{shown}</span>
          {seat.more > 0 ? <span className={cn('flex-none', TERTIARY)}>{t('andMore', { count: seat.more })}</span> : null}
        </StateLine>
      );
    }
    case 'works':
      return <StateLine glyph="works" hasButton={seat.silentSince !== null} end={seat.silentSince === null ? null : <><span data-testid="talk-silent">{t('silent', { time: clock(Date.parse(seat.silentSince)) })}</span>{open}</>}>{ofScreen('group.working')}</StateLine>;
    case 'answered':
      return (
        <StateLine glyph="done" end={seat.files > 0 ? <><span>{t('turnFiles', { count: seat.files })}</span>{seat.lines ? <Figures lines={seat.lines} /> : null}</> : null}>
          <span>{t('answered', { time: clock(Date.parse(seat.at)) })}</span>
          {seat.tookMs === null || seat.tookMs < 1000 ? null : <span className={TERTIARY}>{t('took', { duration: ageWords(stepAgeOf(0, seat.tookMs, 'active').text) })}</span>}
        </StateLine>
      );
    case 'stopped': return <StateLine glyph="stopped">{ofScreen('startWork.stopped')}</StateLine>;
    case 'failed':
      return (
        <StateLine glyph="stopped" hasButton end={open}>
          <span className="py-1.5">
            <span className="block">{seat.at === null ? ofScreen('state.failed') : t('failedAt', { time: clock(Date.parse(seat.at)) })}</span>
            {seat.help === null ? null : <span className={cn('block', TERTIARY)}>{helpWords(seat.help)}</span>}
          </span>
        </StateLine>
      );
    case 'asksThere': return <AskedThere key={seat.ask?.id ?? ''} ask={seat.ask} open={open} />;
  }
}

/** Said when the state changes; neither the command nor its age is read out as it moves. */
function useSaid(seat: Seat, nowMs: number): string {
  const t = useTranslations('workStatus');
  const clock = useClockTime(nowMs);
  if (seat === null) return '';
  switch (seat.is) {
    case 'step': case 'works': return t('group.working');
    case 'answered': return t('conversation.answered', { time: clock(Date.parse(seat.at)) });
    case 'stopped': return t('startWork.stopped');
    case 'failed': return seat.help === 'usageLimit' ? t('conversation.limit.metUnknown') : seat.at === null ? t('state.failed') : t('conversation.failedAt', { time: clock(Date.parse(seat.at)) });
    case 'asksThere': return seat.ask?.answerable === 'here' ? '' : t('conversation.inTerminal');
  }
}

/** What stands in the conversation already, so that no line says it again. */
export interface ToldAbove {
  /** The row its agent is at says that it works. */
  work: boolean;
  /** The answer has its end under it. */
  answer: boolean;
}

function useSeat(talk: TalkView, nowMs: number): Seat {
  const [silentAtMs, setSilentAtMs] = useState(0);
  const silent = silentFrom(talk, TURN_SILENCE_LIMIT_MS);
  useTimeout(() => setSilentAtMs(silent!), silent === null ? null : { at: silent });
  return seatOf(talk, { nowMs: Math.max(nowMs, silentAtMs), silentAfterMs: TURN_SILENCE_LIMIT_MS });
}

const OpenTerminal = ({ onPress }: { onPress: () => void }) => {
  const t = useTranslations('workStatus.conversation');
  return <Button size="xs" variant="outline" data-testid="talk-open-terminal" onClick={onPress}>{t('open')}</Button>;
};

/** What the agent does now, or came to, under the last words. Nothing stands here where nobody knows, and where those words say it. */
export function TalkStands({ of, account, talk, nowMs, told, isMessageUnderWay = false, onOpenTerminal }: {
  of: TalkOf;
  /** Of Claude Code, which it runs on; `null` for the terminal's own. */
  account: string | null;
  talk: TalkView;
  nowMs: number;
  told: ToldAbove;
  /** One stands right below, and the end of the turn before would read as said of it. */
  isMessageUnderWay?: boolean;
  onOpenTerminal: () => void;
}) {
  const seat = useSeat(talk, nowMs);
  if (seat === null || seat.is === 'asksThere') return null;
  if (metLimitOf(talk) !== null) return isMessageUnderWay ? null : <TalkLimit of={of} talk={talk} account={account} />;
  if (seat.is === 'answered' && (told.answer || isMessageUnderWay)) return null;
  if (told.work && (seat.is === 'step' || (seat.is === 'works' && seat.silentSince === null))) return null;
  return <div data-testid="talk-seat" data-is={seat.is} className="@container -mt-5"><SeatLine seat={seat} nowMs={nowMs} open={<OpenTerminal onPress={onOpenTerminal} />} /></div>;
}

/** Says the state to a screen reader, and shows a question that only the terminal can answer. */
export function TalkSeat({ talk, isAskedInTerminal, nowMs, onOpenTerminal }: { talk: TalkView; /** Its list says so of a dialog of the program's own, which no conversation tells of. */ isAskedInTerminal: boolean; nowMs: number; onOpenTerminal: () => void }) {
  const told = useSeat(talk, nowMs);
  const isAtWork = told?.is === 'step' || told?.is === 'works' || told?.is === 'asksThere';
  const seat: Seat = isAskedInTerminal && !isAtWork ? { is: 'asksThere', ask: null } : told;
  const said = useSaid(seat, nowMs);
  return (
    <>
      <p role="status" className="sr-only">{said}</p>
      {seat?.is === 'asksThere' ? (
        <div data-testid="talk-seat" data-is={seat.is} className={cn('@container flex min-h-0 flex-col bg-[color:var(--color-overlay-1)]', TALK_CARD_CLASS)}>
          <SeatLine seat={seat} nowMs={nowMs} open={<OpenTerminal onPress={onOpenTerminal} />} />
        </div>
      ) : null}
    </>
  );
}
