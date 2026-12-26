import type { TalkChange } from '@/shared/contract/task-asks';
import { taken } from '@/shared/lib/agent-chat/talk/talk-view';

import { turnSince, type TurnBecame } from './standing-of-talk';
import type { TalkOpened, TalkOpening, TalkWire, ViewOfTalk } from './talk-contract';

type OverTurn = Exclude<TurnBecame, { kind: 'goes-on' }>;

interface Heard {
  /** `change` is already in `view`. `null`: the whole present came, at first or again after a gap. */
  onHeard: (view: ViewOfTalk, change: TalkChange | null) => void;
}

/**
 * One terminal of Claude Code and what is heard of it, one after another over the life of a conversation.
 * Once an awaited turn is over nothing more is told until `resume`, so a turn that follows at once, as a
 * queued message does, never meets the rules of the one before.
 */
export function createTalkLink(wire: TalkWire, { onHeard }: Heard) {
  let terminal: string | null = null;
  let view: ViewOfTalk | null = null;
  let close: (() => void) | null = null;
  let waiting: { since: string | null; resolve: (became: OverTurn) => void } | null = null;
  let isHeld = false;
  let untold: (ViewOfTalk | TalkChange)[] = [];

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
      view = change === null ? (next as ViewOfTalk) : taken(view!, change);
      onHeard(view, change);
      settle();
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
    lastTurn: () => view?.turns.at(-1)?.id ?? null,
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
          left?.resolve({ kind: 'failed', error: 'talk-lost' });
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
