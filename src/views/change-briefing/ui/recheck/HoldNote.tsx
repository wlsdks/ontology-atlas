import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import type { RecheckGitState } from '@/shared/lib/git/tauri-recheck';
import { useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import { cn } from '@/shared/lib/cn';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { controlClass } from '@/shared/ui/control-class';
import { Link } from '@/shared/ui/routing/link';

import { FOLDED_QUESTION, YIELDS } from './folded-question';

/**
 * Why Still true cannot be saved now, under the button it is about. No screen switches a branch, so on
 * the remote's default branch the step is a request drafted in the map's conversation, which the person
 * reads and sends.
 */
export function HoldNote({ hold }: { hold: NonNullable<RecheckGitState['hold']> }) {
  const t = useTranslations('changeBriefing.recheck');
  const gitHold = useGitHoldSentence();
  const { handle } = useLocalVaultState('handle');
  const onDefault = hold.reason === 'branch';
  return <div data-testid="recheck-hold" data-hold={hold.reason} data-opened="hold" className={cn('mt-1.5 space-y-2', FOLDED_QUESTION.opened, YIELDS.hold)}>
    <p role="status" className="text-label text-[color:var(--color-text-tertiary)] [word-break:keep-all]">
      {onDefault ? t('holdBranch', { branch: hold.detail }) : t('holdGit', { reason: gitHold(hold.detail) })}
    </p>
    {onDefault ? <Link
      {...DESTINATION_ADDRESS.map}
      onClick={() => queueAgentChatIntent(null, t('holdBranchPrompt', { branch: hold.detail }), (handle && getTauriVaultRootPath(handle)) || null, 'draft')}
      className={controlClass({ shape: 'chip', size: 'md', tone: 'strong', hoverSurface: 'lift', className: 'w-full justify-center border-[color:var(--color-border-soft)]' })}
    >{t('holdBranchAsk')}</Link> : null}
  </div>;
}
