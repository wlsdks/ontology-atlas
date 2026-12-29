import { useTranslations } from 'use-intl';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { cn } from '@/shared/lib/cn';
import { TEXT_EDGE_FOCUS } from '@/shared/ui/controls/text-press';

const SAYS = { idle: 'copyCommand', copied: 'copied', done: 'copied', failed: 'failed' } as const;

/** One press that copies the command. Its word stands on a filled box, so that the line does not look typeable. */
export function CommandLine({ command }: { command: string }) {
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
        className={cn('group flex min-h-11 w-full items-center justify-between gap-4 rounded-card bg-[color:var(--color-canvas)] py-1.5 pr-1.5 pl-3.5 text-left', TEXT_EDGE_FOCUS)}
      >
        <code className="min-w-0 font-mono text-code leading-code [overflow-wrap:anywhere] text-[color:var(--color-text-primary)]">{command}</code>
        <span className="grid h-8 shrink-0 place-items-center rounded-chip bg-[color:var(--color-overlay-3)] px-3.5 text-body leading-body font-[var(--font-weight-signature)] whitespace-nowrap text-[color:var(--color-text-primary)] transition-[background-color,translate] group-hover:bg-[color:var(--color-border-strong)] group-active:translate-y-px motion-reduce:group-active:translate-none">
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
