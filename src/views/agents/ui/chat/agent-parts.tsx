import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { MakerMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { markOf } from '../agent-actions';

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

/** The ground of one agent. An open menu hangs over the plate below it, whose own layers stay within it. */
const PLATE = 'relative isolate min-w-0 rounded-panel bg-[color:var(--color-overlay-1)] px-6 pt-1.5 pb-2.5 has-[[role=menu]]:z-1';

function AgentHead({ entry, unlit = false, beside, under, presses }: {
  entry: ChatAgentEntry;
  /** It cannot work yet. */
  unlit?: boolean;
  beside?: ReactNode;
  under?: ReactNode;
  presses?: ReactNode;
}) {
  return (
    <header className="flex min-h-16 min-w-0 items-center gap-3.5 break-keep @max-[44rem]/page:flex-wrap @max-[44rem]/page:gap-y-2 @max-[44rem]/page:py-2">
      <span className="grid size-6.5 shrink-0 *:size-full"><MakerMark src={markOf(entry.runtime, entry.client).icon} size="title" ink={unlit ? 'quaternary' : 'primary'} /></span>
      <div className="min-w-0 flex-1">
        <div className="flex min-w-0 flex-wrap items-baseline gap-x-6">
          <h2 className="text-title leading-title font-[var(--font-weight-strong)] text-[color:var(--color-text-primary)]">{entry.label}</h2>
          <div className="min-w-0 text-body leading-body text-pretty text-[color:var(--color-text-secondary)] empty:hidden">{beside}</div>
        </div>
        {under ? <div className="min-w-0 text-body leading-body text-pretty text-[color:var(--color-text-tertiary)]">{under}</div> : null}
      </div>
      <div className="flex shrink-0 items-center gap-2 empty:hidden">{presses}</div>
    </header>
  );
}

/** An agent with accounts to show or a command to run: its name and its presses, and a row for each account under them. */
export function LargeAgent({ entry, unlit, beside, presses, hidden, children, ...data }: {
  entry: ChatAgentEntry;
  unlit?: boolean;
  beside?: ReactNode;
  presses: ReactNode;
  hidden: boolean;
  children: ReactNode;
  [data: `data-${string}`]: string;
}) {
  return (
    <li aria-label={entry.label} {...data} hidden={hidden} className={cn(PLATE, 'col-span-full')}>
      <AgentHead entry={entry} unlit={unlit} beside={beside} presses={presses} />
      {children}
    </li>
  );
}

/** An agent on one line: its name, its state and one fact, with its press at the right. */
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
    <li {...data} hidden={hidden} className={PLATE}>
      <div data-testid={block}>
        <div {...chat}><AgentHead entry={entry} beside={state} under={fact} presses={press || menu ? <>{press}{menu}</> : null} /></div>
      </div>
      {answer}
    </li>
  );
}
