import { useTranslations } from 'use-intl';

import { WidgetErrorFallback } from '@/shared/ui';

export function TalkNotDrawn({ error, onRetry }: { error: Error; onRetry: () => void }) {
  const t = useTranslations('topology.widgetError');
  return (
    // As high as the talk it stands for, so the frame drawn behind that talk (`beside-sheet`) lies under it.
    <div className="relative z-20 w-0 shrink-0">
      <WidgetErrorFallback error={error} onReset={onRetry} title={t('panelTitle')} body={t('body')} retryLabel={t('retry')} className="absolute right-2 top-2 w-[320px]" />
    </div>
  );
}
