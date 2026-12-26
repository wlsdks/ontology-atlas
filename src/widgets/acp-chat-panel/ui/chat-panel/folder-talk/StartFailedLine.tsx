import { Button } from '@/shared/ui';

import type { ChatT } from '../chat-panel-props';

/** The agent did not come up before anything was said, so nothing of the person's is lost: one line, no alarm. */
export function StartFailedLine({ t, runtimeLabel, onRetry }: {
  t: ChatT;
  runtimeLabel: string;
  onRetry: () => void;
}) {
  return (
    <div role="status" data-testid="talk-start-failed" className="flex shrink-0 items-center gap-2.5 border-t border-[color:var(--color-divider)] pt-3">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[color:var(--color-status-warning)]" />
      <p className="min-w-0 flex-1 break-keep text-body leading-body text-[color:var(--color-text-primary)]">
        {t('folderTalk.failed.start', { agent: runtimeLabel })}
      </p>
      <Button size="md" data-testid="talk-start-again" onClick={onRetry}>{t('folderTalk.failed.again')}</Button>
    </div>
  );
}
