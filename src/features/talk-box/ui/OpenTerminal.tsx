import { useTranslations } from 'use-intl';

import { Button } from '@/shared/ui';

export function OpenTerminal({ onPress }: { onPress: () => void }) {
  const t = useTranslations('talkBox');
  return <Button size="xs" variant="outline" data-testid="talk-box-open-terminal" className="flex-none" onClick={onPress}>{t('openTerminal')}</Button>;
}
