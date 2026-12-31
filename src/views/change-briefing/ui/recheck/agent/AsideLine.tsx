import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import { cn } from '@/shared/lib/cn';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import type { RecheckBoard } from '../../../model/use-recheck-board';

/**
 * How many documents were answered on the branch kept for that, and the way to the default branch. Each
 * repository takes changes its own way, so the act is a request the person reads and sends.
 */
export function AsideLine({ aside }: { aside: RecheckBoard['aside'] }) {
  const t = useTranslations('changeBriefing.recheck.aside');
  const { handle } = useLocalVaultState('handle');
  if (aside === null || aside.answered === 0) return null;
  return <div data-testid="review-aside" className="mx-1 flex flex-none items-center gap-2.5 rounded-panel bg-[color:var(--color-raised)] py-2.5 pr-2.5 pl-3.5">
    <GitBranch size={ICON_SIZE.md} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
    <p title={t('where', { branch: aside.branch })} className="min-w-0 flex-1 text-body text-[color:var(--color-text-primary)] [word-break:keep-all]">
      {t('count', { count: aside.answered })}
      <span className="sr-only"> {t('where', { branch: aside.branch })}</span>
    </p>
    <Link {...DESTINATION_ADDRESS.map} data-testid="review-aside-merge" title={t('askTitle')} onClick={() => queueAgentChatIntent(null, t('prompt', { branch: aside.branch, count: aside.answered }), (handle && getTauriVaultRootPath(handle)) || null, 'draft')}
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'flex-none')}>{t('ask')}</Link>
  </div>;
}
