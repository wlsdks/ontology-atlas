import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { TEXT_EDGE_FOCUS } from '@/shared/ui/controls/text-press';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { AgentName, COLUMNS, PART } from './agent-parts';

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
        <AgentName entry={entry} size="large" unlit className="row-span-2 @max-[54rem]/page:col-span-2 @max-[54rem]/page:row-span-1 @wide/page:row-span-1">{state}</AgentName>
        <CommandLine command={command} />
        <div data-testid="agents-chat-state" data-chat-reason={chatReason} className="col-span-2 flex min-w-0 items-center justify-between gap-6">
          <p className="min-w-0 text-body leading-body text-balance break-keep text-[color:var(--color-text-secondary)]">{says}</p>
          <div className="flex shrink-0 items-center gap-2">{press}{menu}</div>
        </div>
      </div>
      {answer}
    </section>
  );
}

const SAYS = { idle: 'copyCommand', copied: 'copied', done: 'copied', failed: 'failed' } as const;

/** One press that copies the command. Its word stands on a filled box, so that the line does not look typeable. */
function CommandLine({ command }: { command: string }) {
  const t = useTranslations('agents');
  const { state, copy } = useCopyFeedback();
  const words = { copyCommand: t('board.mcpAction.copyCommand'), copied: t('board.mcpAction.copied'), failed: t('chat.copyFailed') };
  const now = SAYS[state];
  return (
    <div className="relative col-span-2 min-w-0 @wide/page:col-span-1">
      <button
        type="button"
        data-testid="agents-chat-command"
        aria-label={t('chat.copyCommandName', { command })}
        onClick={() => void copy(command)}
        className={cn('group relative isolate flex h-12 w-full items-center justify-between gap-4 overflow-clip rounded-chip bg-[color:var(--color-canvas)] pr-2 pl-4 text-left', TEXT_EDGE_FOCUS)}
      >
        <code className="flex min-w-0 items-center font-mono text-title leading-title whitespace-pre text-[color:var(--color-text-primary)]">
          <span aria-hidden className="text-[color:var(--color-text-tertiary)]">$ </span>
          {command}
          <span aria-hidden className="relative ml-0.5 h-5 w-2.25 bg-[color:var(--color-status-warning)]">
            <span className="absolute top-1/2 left-1/2 -z-10 h-18 w-30 -translate-1/2 bg-[radial-gradient(closest-side,var(--agent-prompt-light),transparent)]" />
            <span className="absolute -bottom-3.5 left-1/2 h-px w-44 -translate-x-1/2 bg-[linear-gradient(90deg,transparent,var(--color-status-warning)_50%,transparent)]" />
          </span>
        </code>
        <span className="grid h-8 shrink-0 place-items-center rounded-chip bg-[color:var(--color-frame)] px-3.5 text-body leading-body font-[var(--font-weight-signature)] whitespace-nowrap text-[color:var(--color-text-primary)] transition-[background-color,translate] group-hover:bg-[color:var(--color-border-strong)] group-active:translate-y-px motion-reduce:group-active:translate-none">
          {/* All its words hold the place, so that none of them moves it. */}
          {Object.entries(words).map(([key, word]) => (
            <span key={key} className={cn('col-start-1 row-start-1', key !== now && 'invisible')}>{word}</span>
          ))}
        </span>
      </button>
      <span role="status" className="sr-only">{now === 'copyCommand' ? null : words[now]}</span>
    </div>
  );
}
