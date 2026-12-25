import type { ReactNode } from 'react';

/** A line over or under a terminal, in the screen's own words, with what the person can do about it. */
export function StageStrip({ testId, text, lines, action }: { testId: string; text: string; lines?: readonly string[]; action?: ReactNode }) {
  return (
    <div role="status" data-testid={testId} className="flex min-h-11 flex-none items-center gap-3 border-y border-[color:var(--color-divider)] bg-[color:var(--color-elevated)] px-4.5 py-2">
      <div className="min-w-0 flex-1">
        <p className="text-body leading-body text-[color:var(--color-text-primary)]">{text}</p>
        {lines && lines.length > 0 ? (
          <pre className="mt-1.5 max-h-30 overflow-y-auto whitespace-pre-wrap break-words font-mono text-label leading-label text-[color:var(--color-text-secondary)]">{lines.join('\n')}</pre>
        ) : null}
      </div>
      {action}
    </div>
  );
}
