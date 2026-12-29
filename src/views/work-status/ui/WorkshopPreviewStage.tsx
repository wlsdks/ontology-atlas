import { useTranslations } from 'use-intl';
import { FolderCode } from 'lucide-react';

import { useLocalVaultState, useOpenFolderManifest } from '@/entities/vault-session';
import { projectSlugsOfDocs, useCodeFolderOffer } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import { homeShort } from '@/shared/lib/work-status/home-short';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, CONNECT_STAGE_LINK_CLASS } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];

/**
 * Work before it has a project to work in: none connected yet, or the connected one not granted on
 * this computer. An open project connects its code folder here for every screen; without one, the folder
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
  const vault = useLocalVaultState('handle');
  const docs = useOpenFolderManifest().docs;
  const { insight } = useOntologyInsight();
  const { offer, loading } = useCodeFolderOffer({
    size: 'md',
    vaultHandle: vault.handle ?? null,
    projectSlugs: ungrantedRoot ? [] : goneProject ? [goneProject] : projectSlugsOfDocs(docs),
    docs,
    nodes: insight?.nodes ?? NO_NODES,
    onConnected,
  });
  const name = ungrantedRoot ? folderName(ungrantedRoot) : null;
  const folder = ungrantedRoot && name ? { name, path: ungrantedRoot, testId: undefined } : offer?.folder;
  const link = name ? <button type="button" className={CONNECT_STAGE_LINK_CLASS} onClick={onChooseOther}>{connect('chooseOther')}</button> : offer?.link;
  return (
    <div data-testid="work-status-stage" data-work-status-state={name ? 'ungranted' : 'choose'} className="mx-auto flex w-full max-w-150 flex-1 flex-col justify-center px-8 pb-16">
      <h2 className="break-keep text-display leading-display font-[var(--font-weight-strong)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]">{t('startWork.start.pick')}</h2>
      <p className="mt-1.5 break-keep text-body-lg leading-body-lg text-[color:var(--color-text-secondary)]">{name ? t(newerGrants ? 'preview.ungrantedNewerBody' : 'preview.ungrantedBody', { name }) : t('startWork.start.pickLead')}</p>
      <div className="mt-6 flex flex-wrap items-center gap-x-4 gap-y-3 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] p-4">
        <FolderCode size={ICON_SIZE.lg} aria-hidden className="flex-none text-[color:var(--color-text-tertiary)]" />
        <div data-testid={folder?.testId} className="min-w-52 flex-1 break-keep">
          <p className="truncate text-body-lg leading-body-lg text-[color:var(--color-text-primary)]">{folder?.name ?? t('startWork.start.folder')}</p>
          <p title={folder?.path} className="text-body leading-body text-[color:var(--color-text-tertiary)] [overflow-wrap:anywhere]">{folder ? homeShort(folder.path) : t('startWork.start.folderNote')}</p>
        </div>
        <div data-feature-stage-action className="flex-none">
          {offer?.action ?? <Button size="md" variant="primary" data-testid="work-status-choose" className={loading ? 'invisible' : undefined} onClick={onChoose}>{name ? t('preview.chooseNamed', { name }) : t('startWork.chooseFolder')}</Button>}
        </div>
      </div>
      {link || offer?.note ? <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-2 pt-3 text-body leading-body text-[color:var(--color-text-tertiary)]">{offer?.note ? <div className="min-w-0 flex-1">{offer.note}</div> : null}{link}</div> : null}
    </div>
  );
}
