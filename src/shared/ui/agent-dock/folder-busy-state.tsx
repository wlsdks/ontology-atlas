import { Square } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Chip } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { RETRY_CHIP_CLASS } from './retry-chip-class';

/** Another conversation's turn holds the folder: whom it waits for, and that turn's Stop. */
export function FolderBusyState({ waiting, onStop }: { waiting: boolean; onStop: (() => void) | null }) {
  const t = useTranslations('acpChat');
  const tCard = useTranslations('workCard');
  return (
    <div
      data-testid="acp-folder-busy"
      role="status"
      aria-live="polite"
      className="agent-panel-stage-swap m-auto grid w-full max-w-[40ch] justify-items-center gap-2 text-center"
    >
      <p className="text-body leading-prose text-[color:var(--color-text-secondary)]">{t(waiting ? 'folderWaiting' : 'folderBusy')}</p>
      {onStop ? (
        <Chip size="lg" tone="secondary" data-testid="acp-folder-busy-stop" onClick={onStop} className={cn(RETRY_CHIP_CLASS, 'mt-3')}>
          <Square size={ICON_SIZE.md} aria-hidden />
          {tCard('stop')}
        </Chip>
      ) : null}
    </div>
  );
}
