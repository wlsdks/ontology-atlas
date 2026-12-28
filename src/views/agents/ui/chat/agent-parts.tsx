import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { markOf } from '../agent-actions';

/**
 * Who the agent or the account is, the two limits, and the dots at the edge. On a narrower page the limits share a column, and
 * beside the agent's panel, below 54rem, they stand under who it is.
 */
export const COLUMNS = 'grid grid-cols-[15rem_minmax(0,1fr)_2rem] gap-x-4 @max-[54rem]/page:grid-cols-[minmax(0,1fr)_2rem] @wide/page:grid-cols-[15rem_minmax(0,1fr)_minmax(0,1fr)_2rem]';

/** One part of the panel; its words start under the page's tabs. */
export const PART = 'min-w-0 bg-[color:var(--color-elevated)] px-6';

/** What an agent carries in either size, so that the page can scroll to it and keep the keyboard on it. */
export const agentData = ({ id, runtime }: ChatAgentEntry) =>
  ({ 'data-agent': id, 'data-testid': `agents-plate-${id}`, 'data-runtime-row-state': runtime.state }) as const;

/** What an agent draws, and where: a `large` one has accounts to show or a command to run, a small one stands beside others. */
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

/** The mark, the name and one line under it, which leads every row of the panel. `unlit`: it cannot work yet. */
export function AgentName({ entry, size, unlit = false, className, children }: {
  entry: ChatAgentEntry;
  size: keyof typeof NAME;
  unlit?: boolean;
  className?: string;
  children?: ReactNode;
}) {
  return (
    <div className={cn('grid min-w-0 grid-cols-[2.5rem_minmax(0,1fr)] items-center justify-items-center gap-x-4', className)}>
      <MakerMark src={markOf(entry.runtime, entry.client).icon} size={size === 'large' ? 'block' : 'heading'} ink={unlit ? 'quaternary' : 'primary'} />
      <div className="w-full min-w-0 break-keep">
        <h2 className={cn('tracking-display font-[var(--font-weight-signature)] text-[color:var(--color-text-primary)]', NAME[size])}>{entry.label}</h2>
        {children ? (
          <p className={cn('text-body leading-body', size === 'large' ? 'text-[color:var(--color-text-secondary)]' : 'text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]')}>{children}</p>
        ) : null}
      </div>
    </div>
  );
}

/** Two stand on a row of a wide page, the second from the weekly limit's column on. */
export const SMALL_AGENTS =
  'grid gap-x-4 py-3 @max-[54rem]/page:py-1 @wide/page:grid-flow-row-dense @wide/page:grid-cols-[calc(16rem+(100%-20rem)/2)_minmax(0,1fr)]';

/** An agent in one row: its name and state, its press, and one fact beside that. */
export function SmallAgent({ entry, state, press, menu, fact, answer, block, chat, hidden, ...data }: {
  entry: ChatAgentEntry;
  state: ReactNode;
  press?: ReactNode;
  menu?: ReactNode;
  fact?: ReactNode;
  /** What a press on it came to, across the panel under it. */
  answer?: ReactNode;
  block?: string;
  /** Names the chat's own part, and why it stands as it does. */
  chat?: { 'data-testid': string; 'data-chat-reason'?: string };
  hidden: boolean;
  [data: `data-${string}`]: string;
}) {
  return (
    <>
      <li {...data} hidden={hidden}>
        <div data-testid={block} className="grid min-h-16 grid-cols-[15rem_minmax(0,1fr)] items-center gap-x-4 @max-[54rem]/page:grid-cols-[13rem_minmax(0,1fr)] @max-[54rem]/page:py-2">
          <AgentName entry={entry} size="small">{state}</AgentName>
          <div {...chat} className="flex min-w-0 items-center gap-1 @max-[54rem]/page:flex-wrap">
            {press}
            {menu}
            {fact ? <div className="min-w-0 pl-3 @max-[54rem]/page:basis-full @max-[54rem]/page:pl-0 text-body leading-body text-balance break-keep text-[color:var(--color-text-tertiary)]">{fact}</div> : null}
          </div>
        </div>
      </li>
      {answer ? <li hidden={hidden} className="col-span-full">{answer}</li> : null}
    </>
  );
}
