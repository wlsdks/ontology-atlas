import { useCallback, useEffect, useState } from 'react';

import type { VaultDoc } from '@/entities/docs-vault';
import type { KnowledgeGraphNode } from '@/entities/knowledge-graph';

import { projectSourceRuntime, type ProjectSourceRuntime } from './project-source-runtime';
import { askedProjectSource } from './project-source-scope';

interface Options {
  vaultHandle: FileSystemDirectoryHandle | null;
  docs: readonly VaultDoc[];
  nodes: readonly KnowledgeGraphNode[];
  pickerTitle: string;
  /** Looks for the repository around the ontology on this project's behalf; one walk of it. */
  proposeFor?: string | null;
  runtime?: ProjectSourceRuntime;
}

/**
 * Connects a folder to a project the caller names, whatever its record says now: the folder given,
 * or the one then picked. It becomes the project's connection for every screen.
 */
export function useConnectFolder({ vaultHandle, docs, nodes, pickerTitle, proposeFor = null, runtime = projectSourceRuntime }: Options) {
  const [state, setState] = useState<'idle' | 'busy' | 'failed'>('idle');
  const vaultPath = vaultHandle ? runtime.rootPathOf(vaultHandle) : null;

  const [found, setFound] = useState<{ project: string; rootPath: string | null } | null>(null);
  const key = vaultPath && proposeFor ? `${vaultPath}\n${proposeFor}` : null;
  useEffect(() => {
    if (!key || !vaultPath || !proposeFor) return;
    let cancelled = false;
    const settle = (rootPath: string | null) => { if (!cancelled) setFound({ project: key, rootPath }); };
    const { scope } = askedProjectSource(proposeFor, nodes, docs);
    void runtime.propose({ vaultPath, projectSlug: proposeFor, scope }).then((answer) => settle(answer?.rootPath ?? null), () => settle(null));
    return () => { cancelled = true; };
    // The repository around the folder is the same whatever its notes say, so a save walks it no more.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key, runtime]);

  /** The folder the person picks, `null` when they pick none or the picker fails. */
  const pick = useCallback(async (): Promise<string | null> => {
    setState('busy');
    try {
      const picked = await runtime.pickRoot(pickerTitle);
      setState('idle');
      return picked;
    } catch {
      setState('failed');
      return null;
    }
  }, [pickerTitle, runtime]);

  /** The folder connected, or `null` when none was picked or the press failed. */
  const connect = useCallback(async (projectSlug: string, rootPath?: string | null): Promise<string | null> => {
    const chosen = rootPath ?? await pick();
    if (!vaultPath || chosen === null) return null;
    setState('busy');
    const { scope } = askedProjectSource(projectSlug, nodes, docs);
    const isConnected = await runtime.measure({ vaultPath, projectSlug, scope, rootPath: chosen })
      .then((result) => result?.kind === 'measured', () => false);
    setState(isConnected ? 'idle' : 'failed');
    return isConnected ? chosen : null;
  }, [docs, nodes, pick, runtime, vaultPath]);

  return {
    connect,
    pick,
    busy: state === 'busy',
    failed: state === 'failed',
    /** The repository around the ontology, `null` with none. */
    proposed: found?.project === key ? found.rootPath : null,
    isLooking: key !== null && found?.project !== key,
  };
}
