import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { topologyProjectNodeAddress } from '@/entities/project';
import { useCodeFolderOffer } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import { FolderPathLine } from '@/features/vault-switch';
import { buttonVariants } from '@/shared/ui';
import { Link } from '@/shared/ui/routing/link';

import { StartHeroFrame } from './StartHeroFrame';

const NO_NODES: NonNullable<ReturnType<typeof useOntologyInsight>['insight']>['nodes'] = [];
const LINE = 'h-0.75 min-w-6 flex-1 rounded-full bg-[color:var(--color-text-primary)]';
const OPEN_END = 'size-4 shrink-0 rounded-full border-3 border-[color:var(--color-text-primary)]';

/** The ontology folder and the code it stands for, with the gap between them still open. */
function GapPicture({ name }: { name: string }) {
  const t = useTranslations('harnessStart');
  return (
    <div data-testid="harness-start-gap" className="flex h-16 items-center gap-5 text-body-lg text-[color:var(--color-text-primary)]">
      <span className="shrink-0">{t('connect.ontology')}</span>
      <span aria-hidden className="flex min-w-0 flex-1 items-center">
        <span className={LINE} />
        <span className={OPEN_END} />
        <span className="mx-3 h-0 w-28 shrink border-t-2 border-dashed border-[color:var(--color-border-strong)]" />
        <span className={OPEN_END} />
        <span className={LINE} />
      </span>
      <span className="max-w-[16rem] min-w-0 shrink-0 truncate rounded-card bg-[color:var(--color-elevated)] px-3 py-1.5 font-mono text-body">{name}</span>
    </div>
  );
}

/** A map that has recorded no code folder: connecting one is what opens every answer under it. */
export function ConnectHero({ vaultHandle, projectSlugs, docs, titleId, onConnected }: {
  vaultHandle: FileSystemDirectoryHandle;
  projectSlugs: readonly string[];
  docs: readonly VaultDoc[];
  titleId: string;
  onConnected: () => void;
}) {
  const t = useTranslations('harnessStart');
  const harness = useTranslations('harness');
  const { insight } = useOntologyInsight();
  const { offer, loading } = useCodeFolderOffer({ projectSlugs, vaultHandle, nodes: insight?.nodes ?? NO_NODES, docs, onConnected, size: 'md' });
  const folder = offer?.folder;
  const [projectSlug] = projectSlugs;
  return (
    <StartHeroFrame
      kind="connect"
      titleId={titleId}
      title={folder ? t('connect.title', { name: folder.name }) : t('connect.titleUnnamed')}
      lead={offer?.trouble ?? ((offer ? offer.isLooking : loading) ? harness('ownFiles.repositoryLooking') : t('connect.lead'))}
      picture={<GapPicture name={folder?.name ?? t('connect.code')} />}
    >
      {offer ? <>{offer.action}{offer.link}</>
        : !loading && projectSlug !== undefined ? <Link {...topologyProjectNodeAddress(projectSlug)} className={buttonVariants({ variant: 'primary', size: 'md' })}>{harness('connectionOnMap')}</Link>
        : null}
      {folder ? <span data-testid={folder.testId} className="min-w-0 font-terminal text-code text-[color:var(--color-text-tertiary)]"><FolderPathLine path={folder.path} /></span> : null}
    </StartHeroFrame>
  );
}
