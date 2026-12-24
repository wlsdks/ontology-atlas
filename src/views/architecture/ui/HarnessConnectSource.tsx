import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { topologyProjectNodeAddress } from '@/entities/project';
import { CodeFolderNote, useCodeFolderOffer, type ProjectSourceRuntime } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import { Link } from '@/shared/ui/routing/link';
import { buttonVariants } from '@/shared/ui';

import { HarnessUnreadStage } from './HarnessUnreadStage';

const NO_DOCS: readonly VaultDoc[] = [];
const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];

export function HarnessConnectSource({ vaultHandle, projectSlug, docs, onConnected, runtime }: {
  vaultHandle: FileSystemDirectoryHandle;
  projectSlug: string | null;
  docs: readonly VaultDoc[] | undefined;
  onConnected: () => void;
  runtime?: ProjectSourceRuntime;
}) {
  const t = useTranslations('harness');
  const { insight } = useOntologyInsight();
  const { offer, connections } = useCodeFolderOffer({
    projectSlug,
    vaultHandle,
    nodes: insight?.nodes ?? NO_NODES,
    docs: docs ?? NO_DOCS,
    onConnected,
    runtime,
  });
  if (projectSlug === null) {
    return <HarnessUnreadStage
      body={t('noProjectBody')}
      action={<Link to="/$locale/projects/" className={buttonVariants({ variant: 'primary', size: 'lg' })}>{t('noProjectAction')}</Link>}
    />;
  }
  if (!offer) {
    return <HarnessUnreadStage
      body={t('noSourceBody')}
      note={connections > 1 ? t('noSourceNote') : <CodeFolderNote />}
      action={<Link {...topologyProjectNodeAddress(projectSlug)} className={buttonVariants({ variant: 'primary', size: 'lg' })}>{t('connectionOnMap')}</Link>}
    />;
  }
  return <HarnessUnreadStage
    body={offer.folder ? t('connectFoundBody', { name: offer.folder.name }) : t('noSourceBody')}
    folder={offer.folder}
    action={offer.action}
    link={offer.link}
    note={offer.note}
  />;
}
