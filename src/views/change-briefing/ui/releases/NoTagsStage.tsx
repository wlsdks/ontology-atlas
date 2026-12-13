import { useTranslations } from 'use-intl';

import { Button, FeatureStage } from '@/shared/ui';
import { BrandPortrait } from '@/shared/ui/marks/moru/brand-portrait';

/** By release in a repository without a Git tag: there is no release to list, or to read commits of. */
export function NoTagsStage({ onRefresh }: { onRefresh: () => void }) {
  const t = useTranslations('releases');
  return <div data-testid="releases-empty" className="flex flex-1 flex-col justify-center py-10">
    <FeatureStage art={() => <div className="flex justify-center"><BrandPortrait expression="curious" /></div>} title={t('empty.title')} body={t('empty.body')}
      action={<Button size="lg" onClick={onRefresh}>{t('empty.readAgain')}</Button>} />
  </div>;
}
