import type { TalkChange, TalkView } from '@/shared/contract/task-asks';
import { taken } from '@/shared/lib/agent-chat/talk/talk-view';

import { TALK_LOST } from '../trouble/acp-trouble';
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
    terminal = null;
    view = null;
    untold = [];
    isHeld = false;
    isLost = false;
    const left = waiting;
    waiting = null;
    left?.resolve({ kind: 'over', stopReason: 'cancelled' });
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
      terminal = opened.terminal;
      const own = terminal;
      const hears = () => terminal === own;
      close = wire.read(own, {
        onSnapshot: (talk) => {
          if (!hears()) return;
          untold = [talk];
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
          untold = view ? [{ ...view, stands: 'ended', asks: [] }] : [];
          tell();
          const left = waiting;
          waiting = null;
          left?.resolve({ kind: 'failed', error: TALK_LOST });
        },
      });
      return opened;
    },
    /** Answers once the turn of which `became` tells is over. */
    untilOver(became: (view: TalkView) => Became): Promise<OverTurn> {
      return new Promise((resolve) => {
        if (isLost && view === null) return resolve({ kind: 'failed', error: TALK_LOST });
        waiting = { became, resolve };
        settle();
      });
    },
    /** Tells nothing more until `resume`, and then the whole present again where that was told last. */
    hold,
    /** What followed the turn that is over may be told now. */
    resume() {
      isHeld = false;
      tell();
    },
    /** The terminal is over, or is another's to end; what waited for it hears that it was cut off. */
    forget,
    async end(): Promise<void> {
      const own = terminal;
      forget();
      if (own !== null) await wire.end(own);
    },
  };
}

export type TalkLink = ReturnType<typeof createTalkLink>;
