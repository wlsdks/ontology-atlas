import type { ReactNode } from 'react';

import { cn } from '@/shared/lib/cn';
import { workingShimmer } from '@/shared/lib/agent-chat/working-ink';
import { RunningRing } from '@/shared/ui/agent-dock/chat-tool-row';

/**
 * The conversation's last line: `live` says what is happening now, or `children` what the turn left.
 * The box keeps its height while it is blank and `live` stays on one line, so words that come and go
 * never move the text above. Only what a stopped turn says may wrap, for a cut notice says less.
 */
export function TurnTail({ live, state, children }: { live: string | null; state: string; children?: ReactNode }) {
  return (
    <div data-testid="acp-turn-tail" data-tail={state} className="flex min-h-6 shrink-0 items-center gap-1.5">
      {live === null ? null : (
        <>
          <RunningRing />
          <span
            data-testid="acp-turn-tail-now"
            className={cn('min-w-0 truncate text-body leading-body text-[color:var(--color-text-secondary)]', workingShimmer(true))}
          >
            {live}
          </span>
        </>
      )}
      {children}
    </div>
  );
}
