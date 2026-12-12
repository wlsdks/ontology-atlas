import { useTranslations } from 'use-intl';
import { RefreshCw } from 'lucide-react';

import { Button, FeatureStage } from '@/shared/ui';
import { BrandPortrait } from '@/shared/ui/marks/moru/brand-portrait';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/** A repository before its first commit, as Start Git leaves it: nothing failed and nothing is to be chosen. */
export function NoCommitsStage({ testId, onRefresh }: { testId: string; onRefresh: () => void }) {
  const t = useTranslations('changeBriefing');
  return <div role="status" data-testid={testId} data-no-commits className="flex flex-1 flex-col justify-center py-10">
    <FeatureStage art={() => <div className="flex justify-center"><BrandPortrait expression="curious" /></div>} title={t('noCommits.title')} body={t('noCommits.body')}
      action={<Button variant="outline" size="lg" onClick={onRefresh}><RefreshCw size={ICON_SIZE.md} aria-hidden />{t('refresh')}</Button>} />
  </div>;
}
