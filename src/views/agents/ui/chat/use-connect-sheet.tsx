import { useState, type ReactNode, type RefObject } from 'react';

import { announceAgentRuntimesChanged } from '@/shared/lib/agent-chat/runtimes-changed';

import type { ChatAgentEntry } from '../../model/chat-agents';
import { useAgentInstalls, type AgentInstall } from '../../model/use-agent-installs';
import { UNLISTED } from '../../model/use-connect-title';
import { DetailsDialog } from './AgentDialogs';
import { ConnectSheet, type FolderEntry } from './ConnectSheet';

/** The sheet that installs an agent or connects it to the open folder, over the page whose press opened it. */
export function useConnectSheet({ here, others, finding, folder, page, onRuntimesChanged }: {
  here: readonly ChatAgentEntry[];
  others: readonly ChatAgentEntry[];
  finding: boolean;
  folder: FolderEntry;
  page: RefObject<HTMLElement | null>;
  onRuntimesChanged: () => void;
}): { installs: ReadonlyMap<string, AgentInstall>; open: (id: string) => void; sheet: ReactNode } {
  const { installs, install } = useAgentInstalls(others.filter((entry) => entry.install === 'app').map((entry) => entry.id), onRuntimesChanged);
  const [sheet, setSheet] = useState<{ id: string; fromWall: boolean; shows: 'connect' | 'details' | null } | null>(null);
  const shown = sheet ? [...here, ...others].find((entry) => entry.id === sheet.id) ?? null : null;
  const show = (shows: 'connect' | 'details' | null) => setSheet((last) => last && { ...last, shows });

  /** The tile that opened the sheet is gone once its agent is here: the focus follows the agent. */
  const followToPlate = () => {
    if (!sheet || sheet.shows !== null || !sheet.fromWall || shown?.install !== 'here') return;
    const press = page.current?.querySelector<HTMLElement>(`[data-testid="agents-chat-row-${CSS.escape(sheet.id)}"]`);
    press?.focus({ preventScroll: true });
    press?.scrollIntoView({ block: 'nearest' });
  };

  return {
    installs,
    open: (id) => setSheet({ id, fromWall: others.some((entry) => entry.id === id), shows: 'connect' }),
    sheet: (
      <>
        {sheet && (shown || sheet.id === UNLISTED) ? (
          <ConnectSheet
            entry={shown}
            open={sheet.shows === 'connect'}
            install={installs.get(sheet.id)}
            finding={finding}
            folder={folder}
            onInstall={(withNode) => void install(sheet.id, withNode)}
            onFindAgain={() => announceAgentRuntimesChanged()}
            onDetails={() => show('details')}
            onClose={() => show(null)}
            onExited={followToPlate}
          />
        ) : null}
        {shown ? <DetailsDialog entry={shown} open={sheet?.shows === 'details'} onClose={() => show(null)} /> : null}
      </>
    ),
  };
}
