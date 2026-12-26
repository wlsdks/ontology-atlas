import { Link } from '@/shared/ui/routing/link';

import { AGENTS_CHAT_ADDRESS } from '@/shared/config/destinations';
import { signInOnAgentsPage } from '@/shared/lib/agent-chat/agents-page-selection';
import { Button } from '@/shared/ui';
import { buttonVariants } from '@/shared/ui/controls/button';

import type { ChatT } from '../chat-panel-props';

/** The agent did not come up before anything was said, so nothing of the person's is lost: one line, no alarm. */
export function StartFailedLine({ t, runtimeId, runtimeLabel, needsSignIn, onRetry }: {
  t: ChatT;
  runtimeId: string;
  runtimeLabel: string;
  needsSignIn: boolean;
  onRetry: () => void;
}) {
  return (
    <div role="status" data-testid="talk-start-failed" className="flex shrink-0 items-center gap-2.5 border-t border-[color:var(--color-divider)] pt-3">
      <span aria-hidden className="size-1.5 shrink-0 rounded-full bg-[color:var(--color-status-warning)]" />
      <p className="min-w-0 flex-1 break-keep text-body leading-body text-[color:var(--color-text-primary)]">
        {t(needsSignIn ? 'folderTalk.failed.signIn' : 'folderTalk.failed.start', { agent: runtimeLabel })}
      </p>
      {needsSignIn ? (
        <Link {...AGENTS_CHAT_ADDRESS} data-testid="talk-sign-in" onClick={() => signInOnAgentsPage(runtimeId)} className={buttonVariants({ size: 'md' })}>
          {t('folderTalk.failed.signInAction')}
        </Link>
      ) : (
        <Button size="md" data-testid="talk-start-again" onClick={onRetry}>{t('folderTalk.failed.again')}</Button>
      )}
    </div>
  );
}
