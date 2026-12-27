import { useCallback, useEffect, useRef, useState } from 'react';

import { installAgentCli, installManagedNode, isTerminalInstallStage, lastInstallProgress, listenInstallProgress, type AgentInstallProgress } from '@/features/agent-install';
import { onAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';
import { holdPage } from '@/shared/lib/desktop-shell/closed-window';
import { useLatestRef } from '@/shared/lib/use-latest-ref';

/** `installed` lasts until detection has looked again, which is what moves the agent to the ones that are here. */
export type AgentInstall = { is: 'installing' | 'installed' } | { is: 'failed'; needsNode: boolean; why: string | null };

/** What Rust answers when it finds no npm to install with (`acp_install_cli`). */
const NO_NPM = 'npm-missing';

/**
 * The installs of programs this page can start, by agent. One goes on in Rust when the page is left, so
 * coming back reads how far it is; `watched` names the agents that may have one.
 */
export function useAgentInstalls(watched: readonly string[], onInstalled: () => void) {
  const [installs, setInstalls] = useState<ReadonlyMap<string, AgentInstall>>(new Map());
  const set = useCallback((id: string, install: AgentInstall) => setInstalls((last) => new Map(last).set(id, install)), []);
  /** Started on this visit: its own answer says how it ended, with the reason an event does not carry. */
  const own = useRef(new Set<string>());
  const onInstalledRef = useLatestRef(onInstalled);

  const follow = useCallback(
    (progress: AgentInstallProgress) => {
      const id = progress.runtimeId;
      if (own.current.has(id) || (progress.job !== 'cli' && progress.job !== 'node')) return;
      if (!isTerminalInstallStage(progress.stage)) set(id, { is: 'installing' });
      else if (progress.stage === 'failed') set(id, { is: 'failed', needsNode: false, why: null });
      else {
        set(id, { is: 'installed' });
        onInstalledRef.current();
      }
    },
    [onInstalledRef, set],
  );

  const ids = watched.join(' ');
  useEffect(() => {
    let alive = true;
    let stop: (() => void) | null = null;
    void listenInstallProgress(null, (progress) => {
      if (alive) follow(progress);
    }).then((unlisten) => {
      if (alive) stop = unlisten;
      else unlisten();
    });
    for (const id of ids.split(' ').filter(Boolean)) {
      void lastInstallProgress(id).then((last) => {
        // One that ended well while the page was away is already in what detection found.
        if (alive && last && last.stage !== 'done') follow(last);
      });
    }
    return () => {
      alive = false;
      stop?.();
    };
  }, [follow, ids]);

  // Looking again is a new answer about every agent, so an old failure ends with it.
  useEffect(() => onAgentRuntimesChanged(() => setInstalls((last) => new Map([...last].filter(([, install]) => install.is !== 'failed')))), []);

  /** `withNode` gets Node.js into the app's folder first, for a computer that has no npm. */
  const install = useCallback(
    async (id: string, withNode: boolean) => {
      if (own.current.has(id)) return;
      own.current.add(id);
      // Quitting stops it, so Atlas may not quit by itself meanwhile.
      holdPage(`install:${id}`, true);
      set(id, { is: 'installing' });
      try {
        if (withNode) await installManagedNode(id);
        await installAgentCli(id);
        set(id, { is: 'installed' });
        onInstalledRef.current();
      } catch (raw) {
        const why = raw instanceof Error ? raw.message : String(raw);
        set(id, { is: 'failed', needsNode: why === NO_NPM, why });
      } finally {
        own.current.delete(id);
        holdPage(`install:${id}`, false);
      }
    },
    [onInstalledRef, set],
  );

  return { installs, install };
}
