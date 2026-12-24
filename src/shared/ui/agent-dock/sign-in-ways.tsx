import { useTranslations } from 'use-intl';

import type { SignInWay } from '@/shared/lib/agent-chat/sign-in-way';

import { CHAT_CHOICE_CLASS, ChatChoiceFace, followChoicePointer } from './chat-choice-card';

const WAYS = ['plan', 'sso', 'console'] as const satisfies readonly SignInWay[];

/**
 * The ways to sign in to Claude, side by side and none chosen: the browser opens only once one is
 * pressed. Pressed again while a sign-in waits, a row takes that one's place.
 */
export function SignInWays({ disabled = false, onChoose }: { disabled?: boolean; onChoose: (way: SignInWay) => void }) {
  const t = useTranslations('agentSetup.ownSignIn');
  return (
    <div role="group" aria-label={t('ask')} data-testid="sign-in-ways" className="grid min-w-0 gap-2">
      {WAYS.map((way) => {
        const detail = way === 'console' ? t('consoleWhat') : null;
        return (
          <button
            key={way}
            type="button"
            data-testid={`sign-in-way-${way}`}
            aria-label={detail ? `${t(way)}. ${detail}` : t(way)}
            disabled={disabled}
            onPointerMove={followChoicePointer}
            onClick={() => onChoose(way)}
            className={CHAT_CHOICE_CLASS}
          >
            <ChatChoiceFace label={t(way)} detail={detail} wraps />
          </button>
        );
      })}
    </div>
  );
}
