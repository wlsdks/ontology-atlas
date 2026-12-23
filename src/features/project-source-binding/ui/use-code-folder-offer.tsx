import { useEffect, useRef, useState, type ReactNode } from 'react';
import { FolderCode, ShieldCheck } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';
import { folderName } from '@/shared/lib/work-status/work-tracks';
import { Button, CONNECT_STAGE_LINK_CLASS } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { cn } from '@/shared/lib/cn';

import { askedProjectSource } from '../lib/project-source-scope';
import { defaultRuntime, useProjectSourceModel, type ProjectSourceRuntime } from '../model/use-project-source-model';

/** What a stage draws to connect the project's code folder: the folder found, its press and the way to another. */
export interface CodeFolderOffer {
  /** The repository the open folder lies in, offered first. */
  folder: { name: string; path: string; testId: string } | undefined;
  action: ReactNode;
  link: ReactNode;
  note: ReactNode;
  /** Opens the folder picker, for a stage whose own action is another press. */
  pick: () => void;
}

/** Where the connection is written, and that nothing leaves. */
export function CodeFolderNote() {
  const t = useTranslations('codeFolder');
  return <><ShieldCheck size={ICON_SIZE.md} aria-hidden className="shrink-0" />{t('note')}</>;
}

/**
 * The way out beside a retry or a grant, for a stage whose connected folder cannot be read: the
 * folder at `rootPath`, or the one then picked, becomes the project's connection for every screen.
 */
export function ConnectAnotherFolder({ vaultHandle, projectSlug, docs, nodes, rootPath, onConnected, runtime = defaultRuntime, className, children }: {
  vaultHandle: FileSystemDirectoryHandle;
  projectSlug: string;
  docs: readonly VaultDoc[];
  nodes: readonly KnowledgeGraphNode[];
  rootPath?: string;
  onConnected: () => void;
  runtime?: ProjectSourceRuntime;
  className: string;
  children: ReactNode;
}) {
  const t = useTranslations('codeFolder');
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  async function connect() {
    const vaultPath = runtime.rootPathOf(vaultHandle);
    if (!vaultPath) return;
    setState('busy');
    try {
      const chosen = rootPath ?? await runtime.pickRoot(t('pickerTitle'));
      if (chosen === null) return setState('idle');
      const { scope } = askedProjectSource(projectSlug, nodes, docs);
      const result = await runtime.measure({ vaultPath, projectSlug, scope, rootPath: chosen });
      if (result?.kind !== 'measured') return setState('failed');
      setState('idle');
      onConnected();
    } catch {
      setState('failed');
    }
  }
  return <>
    <button type="button" className={className} disabled={state === 'busy'} data-testid="code-folder-another" onClick={() => void connect()}>{children}</button>
    {state === 'failed' ? <span role="alert" data-testid="code-folder-error" className="text-body text-[color:var(--color-danger-text)]">{t('failed')}</span> : null}
  </>;
}

/**
 * The one way a screen without code connects the code folder: it writes the project's own
 * connection, the one the map, Harness, Review and Running read, so no screen keeps its own answer.
 * `null` while the project has nothing to connect here (no folder or project open, a folder already
 * connected, or a record that cannot be read), and the screen draws its own way in. A recorded folder
 * that is gone is no connection: the offer stands, and its note names the folder.
 */
export function useCodeFolderOffer({ vaultHandle, projectSlug, docs, nodes, onConnected, runtime }: {
  vaultHandle: FileSystemDirectoryHandle | null;
  projectSlug: string | null;
  docs: readonly VaultDoc[];
  nodes: readonly KnowledgeGraphNode[];
  onConnected: () => void;
  runtime?: ProjectSourceRuntime;
}): { offer: CodeFolderOffer | null; loading: boolean; connections: number } {
  const t = useTranslations('codeFolder');
  const source = useProjectSourceModel({ projectSlug, vaultHandle, nodes, docs, pickerTitle: t('pickerTitle'), runtime });
  const connections = source.view?.bindingCardinality ?? 0;
  const connected = connections > 0 && !source.unreadFolder;
  // Told only of a connection made while the stage stood: one already there on arrival did not end
  // the stage, and telling again would read the same answer in a loop.
  const stoodEmpty = useRef(false);
  const read = source.view !== null;
  useEffect(() => {
    if (!read) return;
    if (!connected) stoodEmpty.current = true;
    else if (stoodEmpty.current) {
      stoodEmpty.current = false;
      onConnected();
    }
  }, [read, connected, onConnected]);

  if (!source.canRunSourceAction || source.view?.nextAction.id !== 'connect_source') {
    return { offer: null, loading: source.loading, connections };
  }
  const found = source.proposalSettled ? source.proposedRoot?.rootPath ?? null : null;
  const pick = () => { void source.runNextAction(); };
  return {
    loading: false,
    connections,
    offer: {
      pick,
      folder: found ? { name: folderName(found), path: found, testId: 'code-folder-found' } : undefined,
      action: found
        ? <Button variant="primary" size="lg" busy={source.busy} data-testid="code-folder-use" onClick={() => { void source.runNextAction({ rootPath: found }); }}>
            <FolderCode size={ICON_SIZE.lg} aria-hidden />
            {t('useThis')}
          </Button>
        : <Button variant="primary" size="lg" className={cn(!source.proposalSettled && 'invisible')} busy={source.busy} disabled={!source.proposalSettled} data-testid="code-folder-pick" onClick={pick}>
            <FolderCode size={ICON_SIZE.lg} aria-hidden />
            {t('connect')}
          </Button>,
      link: found
        ? <button type="button" className={CONNECT_STAGE_LINK_CLASS} disabled={source.busy} data-testid="code-folder-pick" onClick={pick}>{t('chooseOther')}</button>
        : undefined,
      note: source.error
        ? <span role="alert" data-testid="code-folder-error" data-failure-code={source.error} className="text-[color:var(--color-danger-text)]">{t('failed')}</span>
        : source.unreadFolder
          ? <span role="status" data-testid="code-folder-unread" className="min-w-0 [overflow-wrap:anywhere]">
              {t(source.view.topGap?.id === 'source_gone' ? 'gone' : 'unreadable', { path: source.unreadFolder })}
            </span>
          : <CodeFolderNote />,
    },
  };
}
