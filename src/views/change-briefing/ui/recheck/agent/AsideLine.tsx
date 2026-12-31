import type { MouseEvent } from 'react';
import { GitBranch } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent, requestAgentChat } from '@/shared/lib/agent-chat/agent-chat-intent';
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
  if (aside === null || aside.answered.length === 0) return null;
  const askInChat = (event: MouseEvent) => {
    const request = [null, t('prompt', { branch: aside.branch, count: aside.answered.length, reworded: aside.reworded.length }), (handle && getTauriVaultRootPath(handle)) || null, 'draft'] as const;
    // The talk beside this page takes it; with no agent ready there, the map's does.
    if (requestAgentChat(...request)) event.preventDefault();
    else queueAgentChatIntent(...request);
  };
  return <div data-testid="review-aside" className="mx-1 flex flex-none flex-col gap-2.5 rounded-panel bg-[color:var(--color-raised)] p-3">
    <div title={t('where', { branch: aside.branch })} className="flex min-w-0 gap-2.5">
      <GitBranch size={ICON_SIZE.md} aria-hidden className="mt-0.5 flex-none text-[color:var(--color-text-tertiary)]" />
      <p className="min-w-0 flex-1 text-body text-[color:var(--color-text-primary)] [word-break:keep-all]">
        {t('count', { count: aside.answered.length })}
        <span className="block truncate font-mono text-label text-[color:var(--color-text-tertiary)]">{aside.branch}</span>
      </p>
    </div>
    <Link {...DESTINATION_ADDRESS.map} data-testid="review-aside-merge" title={t('askTitle')} onClick={askInChat}
      className={cn(buttonVariants({ variant: 'outline', size: 'sm' }), 'w-full')}>{t('ask')}</Link>
  </div>;
}
