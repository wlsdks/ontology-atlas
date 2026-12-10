import { useTranslations } from 'use-intl';
import { FolderGit2 } from 'lucide-react';

import { Button, PREVIEW_STAGE_LINK_CLASS, PreviewStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

/**
 * Workshop before it can read a repository: none chosen yet, or the chosen one not granted on this
 * Mac. Choosing it in the picker grants it and the screen reads it at once.
 */
export function WorkshopPreviewStage({ ungrantedRoot, onChoose, onChooseOther }: {
  ungrantedRoot?: string;
  onChoose: () => void;
  onChooseOther: () => void;
}) {
  const t = useTranslations('workStatus');
  const preview = useTranslations('previewStage');
  const name = ungrantedRoot?.split('/').filter(Boolean).at(-1);
  return <div data-testid="work-status-stage" data-work-status-state={name ? 'ungranted' : 'choose'} className="flex flex-1 flex-col">
    <PreviewStage
      copy={preview}
      specimen="workshop"
      folder={ungrantedRoot && name ? { name, path: ungrantedRoot } : undefined}
      reserveFolderLine
      title={t('preview.title')}
      body={name ? t('preview.ungrantedBody', { name }) : t('preview.chooseBody')}
      action={<Button size="lg" variant="primary" data-testid="work-status-choose" onClick={onChoose}>
        <FolderGit2 size={ICON_SIZE.lg} aria-hidden />
        {name ? t('preview.chooseNamed', { name }) : t('choose.action')}
      </Button>}
      link={name ? <button type="button" className={PREVIEW_STAGE_LINK_CLASS} onClick={onChooseOther}>{t('preview.chooseOther')}</button> : undefined}
    />
  </div>;
}
