import { useId } from 'react';
import { useTranslations } from 'use-intl';

import { SignInWays } from '@/shared/ui/agent-dock/sign-in-ways';

import { CancelSignIn, SignInWaiting } from './ErrorCard';
import type { ClaudeSignIn } from './use-claude-sign-in';

/**
 * Stands over the composer while this chat has no Claude sign-in. No browser opens before a way is
 * chosen; the words typed below wait and go out once the chat opens.
 */
export function OwnSignInCard({ signIn }: { signIn: ClaudeSignIn }) {
  const t = useTranslations('agentSetup');
  const titleId = useId();
  return (
    <section aria-labelledby={titleId} data-testid="acp-chat-own-sign-in" data-waiting={signIn.running} className="grid shrink-0 gap-4">
      <div className="grid gap-1.5">
        <h3 id={titleId} className="break-keep text-title leading-title font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
          {t(signIn.running ? 'card.titleWaiting' : 'ownSignIn.ask')}
        </h3>
        {signIn.running ? (
          <SignInWaiting />
        ) : (
          <p className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">{t('ownSignIn.why')}</p>
        )}
        {signIn.failed ? (
          <p role="status" data-testid="acp-chat-sign-in-failed" className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
            {t('signIn.notFinished')}
          </p>
        ) : null}
      </div>
      {signIn.running ? (
        <div>
          <CancelSignIn ending={signIn.ending} onCancel={signIn.cancel} />
        </div>
      ) : (
        <SignInWays onChoose={signIn.press} />
      )}
    </section>
  );
}
