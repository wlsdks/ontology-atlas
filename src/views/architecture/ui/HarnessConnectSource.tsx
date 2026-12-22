import { useEffect } from 'react';
import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import { useProjectSourceModel, type ProjectSourceRuntime } from '@/features/project-source-binding';
import { useOntologyInsight } from '@/features/vault-ontology';
import { Link } from '@/shared/ui/routing/link';
import { cn } from '@/shared/lib/cn';
import { FolderCode } from 'lucide-react';
import { Button, buttonVariants, PREVIEW_STAGE_LINK_CLASS } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import { folderNameOf } from '../lib/source-grant';
import { HarnessConnectNote, HarnessUnreadStage } from './HarnessUnreadStage';

const NO_DOCS: readonly VaultDoc[] = [];

export function HarnessConnectSource({ vaultHandle, projectSlug, docs, onConnected, runtime }: {
  vaultHandle: FileSystemDirectoryHandle;
  projectSlug: string | null;
  docs: readonly VaultDoc[] | undefined;
  onConnected: () => void;
  runtime?: ProjectSourceRuntime;
}) {
  const t = useTranslations('harness');
  const { insight } = useOntologyInsight();
  const source = useProjectSourceModel({
    projectSlug,
    vaultHandle,
    nodes: insight?.nodes ?? [],
    docs: docs ?? NO_DOCS,
    pickerTitle: t('connectPickerTitle'),
    runtime,
  });
  const connected = (source.view?.bindingCardinality ?? 0) > 0;
  useEffect(() => {
    if (connected) onConnected();
  }, [connected, onConnected]);

  const connectsHere = source.canRunSourceAction && source.view?.nextAction.id === 'connect_source';
  if (projectSlug === null) {
    return <HarnessUnreadStage
      body={t('noProjectBody')}
      action={<Link to="/$locale/projects/" className={buttonVariants({ variant: 'primary', size: 'lg' })}>{t('noProjectAction')}</Link>}
    />;
  }
  if (!connectsHere) {
    return <HarnessUnreadStage
      body={t('noSourceBody')}
      note={(source.view?.bindingCardinality ?? 0) > 1 ? t('noSourceNote') : <HarnessConnectNote />}
      action={<Link to="/$locale/projects/" className={buttonVariants({ variant: 'primary', size: 'lg' })}>{t('connectSourceAction')}</Link>}
    />;
  }

  const proposed = source.proposalSettled ? source.proposedRoot : null;
  const pick = () => { void source.runNextAction(); };
  return <HarnessUnreadStage
    body={proposed ? t('connectFoundBody', { name: folderNameOf(proposed.rootPath) }) : t('noSourceBody')}
    note={source.error
      ? <span role="alert" data-testid="harness-connect-error" data-failure-code={source.error} className="text-[color:var(--color-danger-text)]">{t('connectFailed')}</span>
      : <HarnessConnectNote />}
    action={proposed
      ? <Button variant="primary" size="lg" disabled={source.busy} data-testid="harness-connect-found"
          onClick={() => { void source.runNextAction({ rootPath: proposed.rootPath }); }}>
          <FolderCode size={ICON_SIZE.lg} aria-hidden />
          {t('connectFoundAction', { name: folderNameOf(proposed.rootPath) })}
        </Button>
      : <Button variant="primary" size="lg" className={cn(!source.proposalSettled && 'invisible')} disabled={source.busy || !source.proposalSettled} data-testid="harness-connect-pick" onClick={pick}>
          <FolderCode size={ICON_SIZE.lg} aria-hidden />
          {t('connectPickAction')}
        </Button>}
    link={proposed
      ? <button type="button" className={PREVIEW_STAGE_LINK_CLASS} disabled={source.busy} data-testid="harness-connect-pick" onClick={pick}>{t('connectOtherAction')}</button>
      : undefined}
  />;
}
