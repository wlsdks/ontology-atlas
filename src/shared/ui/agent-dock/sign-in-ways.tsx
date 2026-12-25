import { useTranslations } from 'use-intl';

import type { SignInWay } from '@/shared/lib/agent-chat/sign-in-way';

import { Button } from '../controls/button';

const WAYS = ['plan', 'sso'] as const satisfies readonly SignInWay[];

/**
 * The ways to sign in to Claude, one under the other (`inRow` beside it) and none chosen: the browser opens only once one is
 * pressed. Pressed again while a sign-in waits, a row takes that one's place. Anthropic Console signs in
 * the whole computer, so it is only named, as something made in a terminal.
 */
export function SignInWays({ disabled = false, inRow = false, onChoose }: { disabled?: boolean; inRow?: boolean; onChoose: (way: SignInWay) => void }) {
  const t = useTranslations('agentSetup.ownSignIn');
  return (
    <div role="group" aria-label={t('ask')} data-testid="sign-in-ways" className="grid min-w-0 gap-2">
      <div className={inRow ? 'flex flex-wrap gap-2' : 'grid w-fit min-w-44 gap-2'}>
        {WAYS.map((way) => (
          <Button key={way} variant="outline" size="sm" data-testid={`sign-in-way-${way}`} disabled={disabled} onClick={() => onChoose(way)} className="justify-start">
            {t(way)}
          </Button>
        ))}
      </div>
      <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{t('console')}</p>
    </div>
  );
}
