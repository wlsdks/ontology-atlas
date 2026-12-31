import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import type { RecheckGitState } from '@/shared/lib/git/tauri-recheck';
import { useGitHoldSentence } from '@/shared/lib/git/use-git-hold-sentence';
import { gitDocumentAddress } from '@/shared/lib/navigation/git-address';
import { cn } from '@/shared/lib/cn';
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

/** What Git waits for is told on its own screen. */
export function HoldNote({ hold, docSlug, concept }: { hold: NonNullable<RecheckGitState['hold']>; docSlug: string; concept: string }) {
  const t = useTranslations('changeBriefing.recheck');
  const gitHold = useGitHoldSentence();
  return <ActFirst testId="recheck-hold" hold={hold.reason} why={t('holdGit', { reason: gitHold(hold) })} act={<InGit docSlug={docSlug} concept={concept} />} />;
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
