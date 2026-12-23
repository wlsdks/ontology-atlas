import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import type { RecheckGitState } from '@/shared/lib/git/tauri-recheck';
import { useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

/**
 * Why no part can be marked still true now, said over the list before anyone presses. No screen
 * switches a branch, so on the remote's default branch the step is a request drafted in the map's
 * conversation, which the person reads and sends.
 */
export function HoldNote({ hold }: { hold: NonNullable<RecheckGitState['hold']> }) {
  const t = useTranslations('changeBriefing.recheck');
  const gitHold = useGitHoldSentence();
  const { handle } = useLocalVaultState('handle');
  const onDefault = hold.reason === 'branch';
  return <div data-testid="recheck-hold" data-hold={hold.reason} className="flex items-center justify-between gap-6 rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-elevated)] p-[var(--card-pad)]">
    <p role="status" className="min-w-0 text-body text-[color:var(--color-text-primary)] [word-break:keep-all]">
      {onDefault ? t('holdBranch', { branch: hold.detail }) : t('holdGit', { reason: gitHold(hold.detail) })}
    </p>
    {onDefault ? <Link
      {...DESTINATION_ADDRESS.map}
      onClick={() => queueAgentChatIntent(null, t('holdBranchPrompt', { branch: hold.detail }), (handle && getTauriVaultRootPath(handle)) || null, 'draft')}
      className={controlClass({ shape: 'chip', size: 'md', tone: 'strong', hoverSurface: 'lift', className: 'flex-none border-[color:var(--color-border-soft)]' })}
    >{t('holdBranchAsk')}</Link> : null}
  </div>;
}
