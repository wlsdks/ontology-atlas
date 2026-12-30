import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { topologyProjectNodeAddress } from '@/entities/project';
import { useCodeFolderOffer } from '@/features/project-source-binding';
import { FolderPathLine } from '@/features/vault-switch';
import { useOntologyInsight } from '@/features/vault-ontology';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];

/** The list's last group while the map has no code folder: what connecting one adds here, and the press. */
export function HarnessCodeRepository({ vaultHandle, projectSlugs, docs, onConnected }: {
  vaultHandle: FileSystemDirectoryHandle;
  projectSlugs: readonly string[];
  docs: readonly VaultDoc[];
  onConnected: () => void;
}) {
  const t = useTranslations('harness');
  const { insight } = useOntologyInsight();
  const { offer, loading } = useCodeFolderOffer({ projectSlugs, vaultHandle, nodes: insight?.nodes ?? NO_NODES, docs, onConnected, size: 'md' });
  const folder = offer?.folder;
  const isLooking = offer ? offer.isLooking : loading;
  const [projectSlug] = projectSlugs;
  return <>
    <p className="text-pretty text-body text-[color:var(--color-text-secondary)]">
      {offer?.trouble ?? (folder ? t('connectFoundBody', { name: folder.name }) : t(isLooking ? 'ownFiles.repositoryLooking' : 'ownFiles.repositoryBody'))}
    </p>
    {folder ? <div data-testid={folder.testId} className="mt-1 font-terminal text-code text-[color:var(--color-text-tertiary)]"><FolderPathLine path={folder.path} /></div> : null}
    <div className="mt-3 flex min-h-8 flex-wrap items-center gap-x-4 gap-y-2 [&_[role=group]]:items-start">
      {offer ? <>{offer.action}{offer.link}</>
        : !loading && projectSlug !== undefined ? <Link {...topologyProjectNodeAddress(projectSlug)} className={buttonVariants({ variant: 'primary', size: 'md' })}>{t('connectionOnMap')}</Link>
        : null}
    </div>
  </>;
}
