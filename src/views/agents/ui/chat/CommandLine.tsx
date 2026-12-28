import { useTranslations } from 'use-intl';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { TEXT_EDGE_FOCUS } from '@/shared/ui/controls/text-press';

const SAYS = { idle: 'copyCommand', copied: 'copied', done: 'copied', failed: 'failed' } as const;

/**
 * One press that copies the command. Its word stands on a filled box, so that the line does not look typeable. `inRow`: a
 * step lower and without the light, for a place where something else leads.
 */
export function CommandLine({ command, inRow = false }: { command: string; inRow?: boolean }) {
  const t = useTranslations('agents');
  const { state, copy } = useCopyFeedback();
  const words = { copyCommand: t('board.mcpAction.copyCommand'), copied: t('board.mcpAction.copied'), failed: t('chat.copyFailed') };
  const now = SAYS[state];
  return (
    <div className="relative min-w-0">
      <button
        type="button"
        data-testid="agents-chat-command"
        aria-label={t('chat.copyCommandName', { command })}
        onClick={() => void copy(command)}
        className={cn('group relative isolate flex w-full items-center justify-between gap-4 overflow-clip rounded-chip bg-[color:var(--color-canvas)] text-left', inRow ? 'min-h-10 py-1 pr-1 pl-3' : 'h-12 pr-2 pl-4', TEXT_EDGE_FOCUS)}
      >
        <code className={cn('min-w-0 font-mono text-[color:var(--color-text-primary)]', inRow ? 'text-body leading-body [overflow-wrap:anywhere]' : 'flex items-center text-title leading-title whitespace-pre')}>
          <span aria-hidden className="text-[color:var(--color-text-tertiary)]">$ </span>
          {command}
          {inRow ? null : (
            <span aria-hidden className="relative ml-0.5 h-5 w-2.25 bg-[color:var(--color-status-warning)]">
              <span className="absolute top-1/2 left-1/2 -z-10 h-18 w-30 -translate-1/2 bg-[radial-gradient(closest-side,var(--agent-prompt-light),transparent)]" />
              <span className="absolute -bottom-3.5 left-1/2 h-px w-44 -translate-x-1/2 bg-[linear-gradient(90deg,transparent,var(--color-status-warning)_50%,transparent)]" />
            </span>
          )}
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
