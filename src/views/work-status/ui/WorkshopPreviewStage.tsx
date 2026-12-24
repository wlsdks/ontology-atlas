import { useTranslations } from 'use-intl';
import { FolderCode, FolderGit2 } from 'lucide-react';

import { useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { projectSlugsOfDocs, useCodeFolderOffer } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, CONNECT_STAGE_LINK_CLASS, PreviewStage } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];

/**
 * Running before it can read a repository: none connected yet, or the connected one not granted on
 * this Mac. An open project connects its code folder here for every screen; without one, the folder
 * picked is read on this screen alone.
 */
export function WorkshopPreviewStage({ goneProject, ungrantedRoot, newerGrants = false, onChoose, onChooseOther, onConnected }: {
  /** Whose connected folder is not on the disk any more: the one to connect again. */
  goneProject: string | null;
  ungrantedRoot?: string;
  /** A newer Atlas wrote the grants, so choosing the folder holds until Atlas quits. */
  newerGrants?: boolean;
  onChoose: () => void;
  onChooseOther: () => void;
  onConnected: () => void;
}) {
  const t = useTranslations('workStatus');
  const connect = useTranslations('codeFolder');
  const preview = useTranslations('previewStage');
  const vault = useLocalVaultState('handle');
  const docs = useOpenFolderManifest().docs;
  const { insight } = useOntologyInsight();
  const { offer, loading } = useCodeFolderOffer({
    vaultHandle: vault.handle ?? null,
    projectSlugs: ungrantedRoot ? [] : goneProject ? [goneProject] : projectSlugsOfDocs(docs),
    docs,
    nodes: insight?.nodes ?? NO_NODES,
    onConnected,
  });
  const name = ungrantedRoot ? folderName(ungrantedRoot) : null;
  return <div data-testid="work-status-stage" data-work-status-state={name ? 'ungranted' : 'choose'} className="flex flex-1 flex-col">
    <PreviewStage
      copy={preview}
      specimen="workshop"
      folder={ungrantedRoot && name ? { name, path: ungrantedRoot } : offer?.folder}
      reserveFolderLine
      title={t('preview.title')}
      body={name ? t(newerGrants ? 'preview.ungrantedNewerBody' : 'preview.ungrantedBody', { name }) : t('preview.chooseBody')}
      action={offer?.action ?? <Button size="lg" variant="primary" data-testid="work-status-choose" className={loading ? 'invisible' : undefined} onClick={onChoose}>
        {name ? <FolderGit2 size={ICON_SIZE.lg} aria-hidden /> : <FolderCode size={ICON_SIZE.lg} aria-hidden />}
        {name ? t('preview.chooseNamed', { name }) : connect('connect')}
      </Button>}
      link={name ? <button type="button" className={CONNECT_STAGE_LINK_CLASS} onClick={onChooseOther}>{connect('chooseOther')}</button> : offer?.link}
      note={offer?.note}
    />
  </div>;
}
