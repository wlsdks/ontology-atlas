import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { useLocalVaultState } from '@/entities/vault-session';
import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { queueAgentChatIntent } from '@/shared/lib/agent-chat/agent-chat-intent';
import type { RecheckGitState } from '@/shared/lib/git/tauri-recheck';
import { useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import { gitDocumentAddress } from '@/shared/lib/navigation/git-address';
import { cn } from '@/shared/lib/cn';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { ANSWER_NOTE } from './answer-note';

const ACT = cn(buttonVariants({ variant: 'outline', size: 'md' }), 'w-full');

/** What stands in the place of Still right while it cannot be given: the act that has to come first, and why. */
function ActFirst({ act, why, testId, hold }: { act: ReactNode; why: string; testId: string; hold?: string }) {
  return <div data-testid={testId} data-hold={hold} className="min-w-0">
    {act}
    <p role="status" className={ANSWER_NOTE}>{why}</p>
  </div>;
}

/**
 * No screen switches a branch, so on the remote's default branch the act is a request drafted in the map's
 * conversation, which the person reads and sends. Anything else Git waits for is told on its own screen.
 */
export function HoldNote({ hold, docSlug, concept }: { hold: NonNullable<RecheckGitState['hold']>; docSlug: string; concept: string }) {
  const t = useTranslations('changeBriefing.recheck');
  const gitHold = useGitHoldSentence();
  const { handle } = useLocalVaultState('handle');
  if (hold.reason === 'branch') return <ActFirst testId="recheck-hold" hold="branch" why={t('holdBranch', { branch: hold.detail })} act={<Link
    {...DESTINATION_ADDRESS.map}
    onClick={() => queueAgentChatIntent(null, t('holdBranchPrompt', { branch: hold.detail }), (handle && getTauriVaultRootPath(handle)) || null, 'draft')}
    className={ACT}
  >{t('holdBranchAsk')}</Link>} />;
  return <ActFirst testId="recheck-hold" hold={hold.reason} why={t('holdGit', { reason: gitHold(hold.detail) })} act={<InGit docSlug={docSlug} concept={concept} />} />;
}

/** The document holds an edit nobody has committed, which a mark would be committed beside. */
export function UncommittedNote({ docSlug, concept }: { docSlug: string; concept: string }) {
  const t = useTranslations('changeBriefing.recheck');
  return <ActFirst testId="recheck-uncommitted" why={t('uncommitted')} act={<InGit docSlug={docSlug} concept={concept} />} />;
}

function InGit({ docSlug, concept }: { docSlug: string; concept: string }) {
  const t = useTranslations('changeBriefing.recheck');
  return <Link {...gitDocumentAddress(docSlug)} aria-label={t('openInGitLabel', { concept })} className={ACT}>{t('openInGit')}</Link>;
}
