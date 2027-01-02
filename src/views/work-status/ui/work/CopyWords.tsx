import { useTranslations } from 'use-intl';

import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { Button } from '@/shared/ui';

export function CopyWords({ text, word }: { text: string; word?: string }) {
  const t = useTranslations('workStatus.startWork');
  const { state, copy } = useCopyFeedback();
  return <Button size="xs" variant="outline" data-testid="work-copy-words" className="flex-none" onClick={() => void copy(text)}>{state === 'copied' ? t('copied') : (word ?? t('copy'))}</Button>;
}
