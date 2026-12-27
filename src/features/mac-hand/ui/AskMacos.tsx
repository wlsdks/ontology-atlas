import { useTranslations } from 'use-intl';

import { offerAndPress } from '@/shared/lib/atlas-client/act';
import { Button } from '@/shared/ui';

import { useHandPress } from '../model/use-hand-press';
import { HandFailure } from './HandFailure';

/** In a chat: has Atlas Hand ask macOS, and opens the page where the person says yes. */
export function AskMacos({ isLoud }: { isLoud: boolean }) {
  const t = useTranslations('macHandTalk.permission');
  const { press, pressing, failure } = useHandPress();
  return (
    <>
      <Button size="sm" variant={isLoud ? undefined : 'outline'} className="w-fit" data-testid="mac-hand-permission-ask" busy={pressing === 'permission'} onClick={() => void press('permission', () => offerAndPress('hand_permission_ask', {}))}>{t('ask')}</Button>
      <HandFailure sentence={failure} />
    </>
  );
}
