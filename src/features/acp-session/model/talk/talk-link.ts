import type { TalkChange, TalkView } from '@/shared/contract/task-asks';
import { taken } from '@/shared/lib/agent-chat/talk/talk-view';

import { TALK_LOST } from '../trouble/acp-trouble';
import { turnSince, type TurnBecame } from './standing-of-talk';
import type { TalkOpened, TalkOpening, TalkWire } from './talk-contract';

type OverTurn = Exclude<TurnBecame, { kind: 'goes-on' }>;

interface Heard {
  /** `change` is already in `view`. `null`: the whole present came, at first or again after a gap. */
  onHeard: (view: TalkView, change: TalkChange | null) => void;
}

/**
 * One terminal of Claude Code and what is heard of it, one after another over the life of a conversation.
 * Once an awaited turn is over nothing more is told until `resume`, so a turn that follows at once, as a
 * queued message does, never meets the rules of the one before.
 */
export function createTalkLink(wire: TalkWire, { onHeard }: Heard) {
  let terminal: string | null = null;
  let view: TalkView | null = null;
  let close: (() => void) | null = null;
  let waiting: { since: string | null; resolve: (became: OverTurn) => void } | null = null;
  let isHeld = false;
  let lastTurn: string | null = null;
  let untold: (TalkView | TalkChange)[] = [];

  const settle = () => {
    if (!waiting || !view) return;
    const became = turnSince(view, waiting.since);
    if (became.kind === 'goes-on') return;
    const { resolve } = waiting;
    waiting = null;
    isHeld = true;
    resolve(became);
  };
  const tell = () => {
    while (!isHeld && untold.length > 0) {
      const next = untold.shift()!;
      const change = 'kind' in next ? next : null;
      if (change !== null && view === null) continue;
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
    isOver: () => view !== null && (view.stands === 'ended' || view.notBegun !== null),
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
          untold = view ? [{ ...view, stands: 'ended', asks: [] }] : [];
          tell();
          const left = waiting;
          waiting = null;
          left?.resolve({ kind: 'failed', error: TALK_LOST });
        },
      });
      return opened;
    },
    /** Answers once the turn that began after `since` is over. */
    untilOver(since: string | null): Promise<OverTurn> {
      return new Promise((resolve) => {
        waiting = { since, resolve };
        settle();
      });
    },
    /** What followed the awaited turn may be told now. */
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
