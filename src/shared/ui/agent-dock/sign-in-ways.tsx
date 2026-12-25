import { useTranslations } from 'use-intl';

import type { SignInWay } from '@/shared/lib/agent-chat/sign-in-way';

import { ChatChoice } from './chat-choice-card';

const WAYS = ['plan', 'sso'] as const satisfies readonly SignInWay[];

/**
 * The ways to sign in to Claude, side by side and none chosen: the browser opens only once one is
 * pressed. Pressed again while a sign-in waits, a row takes that one's place. Anthropic Console signs in
 * the whole computer, so it is only named, as something made in a terminal.
 */
export function SignInWays({ disabled = false, onChoose }: { disabled?: boolean; onChoose: (way: SignInWay) => void }) {
  const t = useTranslations('agentSetup.ownSignIn');
  return (
    <div role="group" aria-label={t('ask')} data-testid="sign-in-ways" className="grid min-w-0 gap-2">
      {WAYS.map((way) => (
        <ChatChoice
          key={way}
          data-testid={`sign-in-way-${way}`}
          aria-label={t(way)}
          disabled={disabled}
          label={t(way)}
          detail={null}
          wraps
          onChoose={() => onChoose(way)}
        />
      ))}
      <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{t('console')}</p>
    </div>
  );
}
