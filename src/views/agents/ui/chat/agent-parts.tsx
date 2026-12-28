import type { ComponentProps, ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { markOf } from '../agent-actions';

/**
 * Who the agent or the account is, the two limits, and the dots at the edge. On a narrower page the limits share a column, and
 * beside the agent's panel, below 54rem, they stand under who it is.
 */
export const COLUMNS = 'grid grid-cols-[15rem_minmax(0,1fr)_2rem] gap-x-4 @max-[54rem]/page:grid-cols-[minmax(0,1fr)_2rem] @wide/page:grid-cols-[15rem_minmax(0,1fr)_minmax(0,1fr)_2rem]';

/** The ground of one agent, and of nothing else. An open menu hangs over the block below it. */
const BLOCK = 'relative grid min-w-0 rounded-panel bg-[color:var(--color-elevated)] px-6 has-[[role=menu]]:z-1';

/** What an agent carries in either size, so that the page can scroll to it and keep the keyboard on it. */
export const agentData = ({ id, runtime }: ChatAgentEntry) =>
  ({ 'data-agent': id, 'data-testid': `agents-plate-${id}`, 'data-runtime-row-state': runtime.state }) as const;

/** What an agent draws: a `large` one has accounts to show or a command to run, a small one its state and one press. */
export interface AgentView {
  id: string;
  isLarge: boolean;
  view: ReactNode;
  questions?: ReactNode;
}

const NAME = {
  large: 'text-display leading-display',
  small: 'text-title leading-title',
} as const;

/** The mark, the name and what stands under it, which leads every agent's block. `unlit`: it cannot work yet. */
function AgentName({ entry, size, unlit = false, fact, children }: {
  entry: ChatAgentEntry;
  size: keyof typeof NAME;
  unlit?: boolean;
  /** A third line, for what is so of the agent and no state of it. */
  fact?: ReactNode;
  children?: ReactNode;
}) {
  return (
    <div className="grid min-w-0 grow grid-cols-[2.5rem_minmax(0,1fr)] items-center justify-items-center gap-x-4">
      <MakerMark src={markOf(entry.runtime, entry.client).icon} size={size === 'large' ? 'block' : 'heading'} ink={unlit ? 'quaternary' : 'primary'} />
      <div className="w-full min-w-0 break-keep">
        <h2 className={cn('tracking-display font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]', NAME[size])}>{entry.label}</h2>
        {children ? (
          <div className={cn('text-body leading-body', size === 'large' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]')}>{children}</div>
        ) : null}
        {fact ? <div className="text-body leading-body text-pretty text-[color:var(--color-text-tertiary)]">{fact}</div> : null}
      </div>
    </div>
  );
}

/**
 * An agent with accounts to show or a command to run: one row of its name and its presses, and under it what it has to show.
 * It measures its own width, as the page's says nothing of a block that stands beside others.
 */
export function LargeAgent({ entry, unlit, head, line, presses, hidden, children, ...data }: {
  entry: ChatAgentEntry;
  unlit?: boolean;
  /** Keeps the keyboard within the row of its name and its presses. */
  head?: Pick<ComponentProps<'header'>, 'ref' | 'onFocus' | 'onBlur'>;
  /** Under the name. */
  line?: ReactNode;
  presses: ReactNode;
  hidden: boolean;
  children: ReactNode;
  [data: `data-${string}`]: string;
}) {
  return (
    <li aria-label={entry.label} {...data} hidden={hidden} className={BLOCK}>
      <div className="@container/page grid min-w-0 content-center gap-5 py-6">
        <header {...head} className="flex min-w-0 items-center justify-between gap-6 @max-[54rem]/page:flex-wrap @max-[54rem]/page:gap-y-3">
          <AgentName entry={entry} size="large" unlit={unlit}>{line}</AgentName>
          <div className="flex shrink-0 items-center gap-4">{presses}</div>
        </header>
        {children}
      </div>
    </li>
  );
}

/** An agent of three lines: its name, its state and one fact, with its press at the right. */
export function SmallAgent({ entry, state, press, menu, fact, answer, block, chat, hidden, ...data }: {
  entry: ChatAgentEntry;
  state: ReactNode;
  press?: ReactNode;
  menu?: ReactNode;
  fact?: ReactNode;
  /** What a press on it came to. */
  answer?: ReactNode;
  block?: string;
  /** Names the chat's own part, and why it stands as it does. */
  chat?: { 'data-testid': string; 'data-chat-reason'?: string };
  hidden: boolean;
  [data: `data-${string}`]: string;
}) {
  return (
    <li {...data} hidden={hidden} className={cn(BLOCK, 'min-h-28 content-center gap-3 py-5')}>
      <div data-testid={block}>
        <div {...chat} className="flex min-w-0 items-center justify-between gap-6">
          <AgentName entry={entry} size="small" fact={fact}>{state}</AgentName>
          <div className="flex shrink-0 items-center gap-1">{press}{menu}</div>
        </div>
      </div>
      {answer}
    </li>
  );
}
