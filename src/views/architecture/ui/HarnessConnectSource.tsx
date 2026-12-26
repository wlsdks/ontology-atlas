import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { topologyProjectNodeAddress } from '@/entities/project';
import { CodeFolderNote, useCodeFolderOffer } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import type { ProjectSourceRuntime } from '@/shared/lib/project-source/project-source-runtime';
import { Link } from '@/shared/ui/routing/link';
import { buttonVariants } from '@/shared/ui';

import { HarnessUnreadStage } from './HarnessUnreadStage';

const NO_DOCS: readonly VaultDoc[] = [];
const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];

export function HarnessConnectSource({ vaultHandle, projectSlugs, docs, onConnected, runtime }: {
  vaultHandle: FileSystemDirectoryHandle;
  /** The projects a code folder may be connected to; the first one's place on the map says more. */
  projectSlugs: readonly string[];
  docs: readonly VaultDoc[] | undefined;
  onConnected: () => void;
  runtime?: ProjectSourceRuntime;
}) {
  const t = useTranslations('harness');
  const { insight } = useOntologyInsight();
  const { offer, connections } = useCodeFolderOffer({
    projectSlugs,
    vaultHandle,
    nodes: insight?.nodes ?? NO_NODES,
    docs: docs ?? NO_DOCS,
    onConnected,
    runtime,
  });
  const [projectSlug] = projectSlugs;
  if (projectSlug === undefined) {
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
