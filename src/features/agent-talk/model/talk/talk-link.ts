import type { TalkChange, TalkView } from '@/shared/contract/task-asks';
import { taken, withEarlier } from '@/shared/lib/agent-chat/talk/talk-view';

import { TALK_LOST } from '../trouble/talk-trouble';
import { openTalks } from './past-talks';
import type { TurnBecame } from './standing-of-talk';
import type { TalkOpened, TalkOpening, TalkWire } from './talk-contract';

type Became = TurnBecame | { kind: 'not-entered' };
type OverTurn = Exclude<Became, { kind: 'goes-on' }>;

interface Heard {
  /** `change` is already in `view`. `null`: the whole present came, at first or again after a gap. */
  onHeard: (view: TalkView, change: TalkChange | null) => void;
}

/**
 * One terminal of Claude Code and what is heard of it, one after another over the life of a conversation.
 * Once a turn is over nothing more is told until `resume`, so a turn that follows at once, as a queued
 * message does, never meets the rules of the one before.
 */
export function createTalkLink(wire: TalkWire, { onHeard }: Heard) {
  let terminal: string | null = null;
  let view: TalkView | null = null;
  let close: (() => void) | null = null;
  let waiting: { became: (view: TalkView) => Became; resolve: (became: OverTurn) => void } | null = null;
  let isHeld = false;
  let lastTurn: string | null = null;
  let untold: (TalkView | TalkChange)[] = [];
  let isLost = false;
  /** What was told last was the whole present, in which more than one turn may stand. */
  let wasWhole = false;
  /** The agent of the conversation that was taken up had ended before, so there is no terminal to end. */
  let isOnlyRead = false;
  let firstCame: (talk: TalkView | null) => void = () => {};

  const hold = () => {
    if (isHeld) return;
    isHeld = true;
    if (wasWhole && view) untold.unshift(view);
  };

  const settle = () => {
    if (!waiting || !view) return;
    const became = waiting.became(view);
    if (became.kind === 'goes-on') return;
    const { resolve } = waiting;
    waiting = null;
    hold();
    resolve(became);
  };
  const tell = () => {
    while (!isHeld && untold.length > 0) {
      const next = untold.shift()!;
      const change = 'kind' in next ? next : null;
      if (change !== null && view === null) continue;
      wasWhole = change === null;
      view = change === null ? (next as TalkView) : taken(view!, change);
      onHeard(view, change);
      settle();
      lastTurn = view?.turns.at(-1)?.id ?? lastTurn;
    }
  };
  const forget = () => {
    close?.();
    close = null;
    if (terminal !== null) openTalks.leave(terminal);
    terminal = null;
    view = null;
    untold = [];
    isHeld = false;
    isLost = false;
    isOnlyRead = false;
    firstCame(null);
    const left = waiting;
    waiting = null;
    left?.resolve({ kind: 'over', stopReason: 'cancelled' });
  };

  const listen = (own: string) => {
    terminal = own;
    openTalks.hold(own);
    const hears = () => terminal === own;
    close = wire.read(own, {
      onSnapshot: (talk) => {
        if (!hears()) return;
        untold = [talk];
        firstCame(talk);
        tell();
      },
      onChange: (change) => {
        if (!hears()) return;
        untold.push(change);
        tell();
      },
      // Nothing more is heard of it, which for whoever waits is the same as its end.
      onFailed: () => {
        if (!hears()) return;
        isLost = true;
        firstCame(null);
        untold = view ? [{ ...view, stands: 'ended', asks: [] }] : [];
        tell();
        const left = waiting;
        waiting = null;
        left?.resolve({ kind: 'failed', error: TALK_LOST });
      },
    });
  };

  const untilOver = (became: (view: TalkView) => Became): Promise<OverTurn> => new Promise((resolve) => {
    if (isLost && view === null) return resolve({ kind: 'failed', error: TALK_LOST });
    waiting = { became, resolve };
    settle();
  });
  const resume = () => {
    isHeld = false;
    tell();
  };

  return {
    terminal: () => terminal,
    view: () => view,
    /** Also after its terminal ended: the one that goes on tells the same turns first. */
    lastTurn: () => lastTurn,
    /** Another conversation begins here, or one goes on whose last turn was `turn`. */
    takesUp(turn: string | null) {
      lastTurn = turn;
    },
    isOver: () => isLost || (view !== null && (view.stands === 'ended' || view.notBegun !== null)),
    async open(opening: TalkOpening): Promise<TalkOpened> {
      const opened = await wire.open(opening);
      if (opened.kind !== 'opened') return opened;
      listen(opened.terminal);
      return opened;
    },
    /**
     * Takes up what was said under `own`, whether or not an agent runs there, from its first line. `false` where
     * nothing of it is heard. An agent that runs is not told of it.
     */
    async join(own: string): Promise<boolean> {
      isHeld = true;
      const first = await new Promise<TalkView | null>((resolve) => {
        firstCame = resolve;
        listen(own);
      });
      let whole = first;
      while (whole !== null && whole.earlier > 0 && whole.lines.length > 0) {
        const before = await wire.before(own, whole.lines[0]!.id);
        if (terminal !== own) return false;
        if (before === 'lost' || before.lines.length === 0) break;
        whole = withEarlier(whole, before);
      }
      if (whole === null || terminal !== own) return false;
      isOnlyRead = whole.stands === 'ended';
      // What came meanwhile is told after it.
      untold = [whole, ...(untold[0] === first ? untold.slice(1) : untold)];
      isHeld = false;
      tell();
      return true;
    },
    /** Answers once the turn of which `became` tells is over. */
    untilOver,
    /** Answers once a message can go to the agent, or none ever will. */
    async untilHeard(): Promise<void> {
      const isWaitedFor = ({ hears, stands, notBegun }: TalkView) => hears === 'not-yet' && stands !== 'ended' && notBegun === null;
      await untilOver((now) => (isWaitedFor(now) ? { kind: 'goes-on' } : { kind: 'over', stopReason: 'end_turn' }));
      resume();
    },
    /** Tells nothing more until `resume`, and then the whole present again where that was told last. */
    hold,
    /** What followed the turn that is over may be told now. */
    resume,
    /** The terminal is over, or is another's to end; what waited for it hears that it was cut off. */
    forget,
    async end(): Promise<void> {
      const own = isOnlyRead ? null : terminal;
      forget();
      if (own === null) return;
      // Still held once it ended: a list that was read before then calls it running.
      openTalks.hold(own);
      try {
        await wire.end(own);
      } catch (failure) {
        openTalks.leave(own);
        throw failure;
      }
    },
  };
}

export type TalkLink = ReturnType<typeof createTalkLink>;
