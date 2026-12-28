import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { AgentName, COLUMNS, PART } from './agent-parts';
import { CommandLine } from './CommandLine';

/** An agent nobody is signed in to: the command that signs in, on a terminal's line, stands where its figures will. */
export function SignInPrompt({ entry, state, command, says, press, menu, answer, block, chatReason, hidden, ...data }: {
  entry: ChatAgentEntry;
  state: string;
  command: string;
  says: string;
  press?: ReactNode;
  menu?: ReactNode;
  answer?: ReactNode;
  block?: string;
  chatReason?: string;
  hidden: boolean;
  [data: `data-${string}`]: string;
}) {
  return (
    <section aria-label={entry.label} {...data} hidden={hidden} className={PART}>
      <div data-testid={block} className={cn(COLUMNS, 'min-h-28 items-center gap-y-2 pt-5 pb-3.5 @wide/page:py-0')}>
        <AgentName entry={entry} size="large" unlit className="row-span-2 @max-[54rem]/page:col-span-2 @max-[54rem]/page:row-span-1 @wide/page:row-span-1"><span role="status">{state}</span></AgentName>
        <div className="col-span-2 min-w-0 @wide/page:col-span-1"><CommandLine command={command} /></div>
        <div data-testid="agents-chat-state" data-chat-reason={chatReason} className="col-span-2 flex min-w-0 items-center justify-between gap-6">
          <p className="min-w-0 text-body leading-body text-balance break-keep text-[color:var(--color-text-secondary)]">{says}</p>
          <div className="flex shrink-0 items-center gap-2">{press}{menu}</div>
        </div>
      </div>
      {answer}
    </section>
  );
}
