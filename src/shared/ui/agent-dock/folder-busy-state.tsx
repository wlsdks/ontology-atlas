import type { ReactNode } from 'react';
import { Square } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Chip } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { RETRY_CHIP_CLASS } from './retry-chip-class';

/** Another conversation holds the folder: `says` what goes on there, `children` more of it, and that one's Stop. */
export function FolderBusyState({ says, onStop, children }: { says: string; onStop: (() => void) | null; children?: ReactNode }) {
  const tCard = useTranslations('workCard');
  return (
    <div
      data-testid="talk-folder-busy"
      role="status"
      aria-live="polite"
      className="agent-panel-stage-swap m-auto grid w-full max-w-[40ch] justify-items-center gap-2 text-center"
    >
      <p className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">{says}</p>
      {children}
      {onStop ? (
        <Chip size="lg" tone="secondary" data-testid="talk-folder-busy-stop" onClick={onStop} className={cn(RETRY_CHIP_CLASS, 'mt-3')}>
          <Square size={ICON_SIZE.md} aria-hidden />
          {tCard('stop')}
        </Chip>
      ) : null}
    </div>
  );
}
