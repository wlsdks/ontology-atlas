import type { ReactNode } from 'react';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { LargeAgent } from './agent-parts';
import { CommandLine } from './CommandLine';

/** An agent nobody is signed in to: the command that signs in, on a terminal's line, stands where its figures will. */
export function SignInPrompt({ entry, state, command, says, press, menu, answer, chatReason, hidden, ...data }: {
  entry: ChatAgentEntry;
  state: string;
  command: string;
  says: string;
  press?: ReactNode;
  menu?: ReactNode;
  answer?: ReactNode;
  chatReason?: string;
  hidden: boolean;
  [data: `data-${string}`]: string;
}) {
  return (
    <LargeAgent entry={entry} {...data} hidden={hidden} unlit line={<span role="status">{state}</span>} presses={<div className="flex items-center gap-2">{press}{menu}</div>}>
      {/* 35rem holds the longest command and its press, and leaves the hint a whole line beside it. */}
      <div className="grid grid-cols-[minmax(0,35rem)_minmax(0,1fr)] items-center gap-x-6 gap-y-3 @max-[54rem]/page:grid-cols-[minmax(0,35rem)]">
        <CommandLine command={command} />
        <p data-testid="agents-chat-state" data-chat-reason={chatReason} className="min-w-0 text-body leading-body text-balance break-keep text-[color:var(--color-text-secondary)]">{says}</p>
      </div>
      {answer}
    </LargeAgent>
  );
}
