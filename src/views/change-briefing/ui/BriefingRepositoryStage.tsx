import { useTranslations } from 'use-intl';
import { FolderGit2 } from 'lucide-react';

import { usePrefersReducedMotion } from '@/shared/lib/render-timing/use-prefers-reduced-motion';
import { Button, PREVIEW_STAGE_LINK_CLASS, PreviewStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * Merge history before it can read a repository: none is connected, or the connected one is not
 * granted on this Mac. Choosing it in the picker grants it and the page reads it.
 */
export function BriefingRepositoryStage({ onChoose, ungrantedRoot, onChooseOther }: {
  onChoose: () => void;
  /** The repository this ontology folder reads, when this Mac has not granted it. */
  ungrantedRoot?: string;
  onChooseOther?: () => void;
}) {
  const t = useTranslations('gitBriefing');
  const preview = useTranslations('previewStage');
  const reduced = usePrefersReducedMotion();
  const name = ungrantedRoot?.split('/').filter(Boolean).at(-1);
  return <div data-testid="briefing-stage" data-briefing-state={name ? 'ungranted' : 'no-repository'} data-reduced-motion={reduced} className="flex flex-1 flex-col">
    <PreviewStage
      copy={preview}
      specimen="merge"
      folder={ungrantedRoot && name ? { name, path: ungrantedRoot } : undefined}
      title={t('startTitle')}
      body={name ? t('startUngrantedBody', { name }) : t('startBody')}
      action={<Button size="lg" data-briefing-choose onClick={onChoose}>
        <FolderGit2 size={ICON_SIZE.lg} aria-hidden />
        {name ? t('chooseNamed', { name }) : t('connectRepository')}
      </Button>}
      link={name && onChooseOther ? <button type="button" className={PREVIEW_STAGE_LINK_CLASS} onClick={onChooseOther}>{t('connectOtherRepository')}</button> : undefined}
    />
  </div>;
}
