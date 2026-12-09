import { useRef } from 'react';
import { useTranslations } from 'use-intl';

import type { AgentClientId } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { InfoHint } from '@/shared/ui';

import { primaryActionOf, reachCount, type AgentRow } from '../model/agent-paths';
import type { ConnectFeedback } from '../model/use-folder-mcp';
import { AgentPathRow, ROW_GRID } from './AgentPathRow';
import { AgentWires } from './AgentWires';
import { FolderReach } from './FolderReach';

/** Rows | wires | folder: the wire gutter and folder column narrow with the window. */
const BOARD_GRID =
  'grid grid-cols-[minmax(0,1fr)_72px_104px] xl:grid-cols-[minmax(0,1fr)_140px_132px] min-[125rem]:grid-cols-[minmax(0,1fr)_240px_180px]';

/**
 * The agents that can reach this folder, each a row whose wire into the folder carries its state.
 * The winner of the screen: what can work on this folder now, and what one press would add.
 */
export function AgentsBoard({
  rows,
  folderName,
  feedback,
  onOpenChat,
  onConnect,
  onCopyFix,
  onCopyConfig,
  onRuntimesChanged,
}: {
  rows: readonly AgentRow[];
  folderName: string | null;
  feedback: Partial<Record<AgentClientId, ConnectFeedback>>;
  onOpenChat: (runtimeId: string) => void;
  onConnect: (client: AgentClientId) => void;
  onCopyFix: (client: AgentClientId) => void;
  onCopyConfig: (client: AgentClientId) => void;
  onRuntimesChanged: () => void;
}) {
  const t = useTranslations('agents.board');
  const tRuntimes = useTranslations('nav.settingsMenu.runtimes');
  const tServer = useTranslations('docsVault.agentSetup');
  const tConnect = useTranslations('agentConnect');
  const rowsRef = useRef<HTMLUListElement>(null);
  const tileRef = useRef<HTMLSpanElement>(null);
  const primary = primaryActionOf(rows);
  /*
   * Starting a chat links the person's credential files into the app's data folder
   * (`link_credentials`, `src-tauri/src/acp/isolation.rs`); said where a chat can start
   * (`tests/contract/security/acp-disk-disclosure.contract.test.ts`).
   */
  const chatCanStart = rows.some((row) => row.chat.action === 'chat');
  return (
    <section data-testid="agents-board" aria-label={t('boardLabel')} className={BOARD_GRID}>
      <div className="min-w-0">
        <div className={cn(ROW_GRID, 'items-end px-4 pb-2 text-label leading-label text-[color:var(--color-text-quaternary)]')}>
          <span className="col-start-2 min-w-0">{t('heads.agents', { count: rows.length })}</span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{t('heads.chat')}</span>
            {chatCanStart ? (
              <InfoHint label={tRuntimes('hintLabel')} align="left">
                <p data-testid="app-settings-runtimes-disk-note" className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
                  {tRuntimes('diskNote')}
                </p>
              </InfoHint>
            ) : null}
          </span>
          <span className="flex min-w-0 items-center gap-1.5">
            <span className="truncate">{t('heads.mcp')}</span>
            {/* What the MCP lane starts: the server's lifetime and traffic, said where its column begins. */}
            <InfoHint label={tServer('serverHintLabel')} align="left">
              <p data-testid="agent-connect-server-line" className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
                {tConnect('serverLine')}
              </p>
            </InfoHint>
          </span>
        </div>
        <ul
          ref={rowsRef}
          className="min-w-0 overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)]"
        >
          {rows.map((row) => (
            <AgentPathRow
              key={row.id}
              row={row}
              primaryLane={primary?.rowId === row.id ? primary.lane : null}
              mcpFeedback={(row.client && feedback[row.client.id]) || 'idle'}
              onOpenChat={onOpenChat}
              onConnect={() => row.client && onConnect(row.client.id)}
              onCopyFix={() => row.client && onCopyFix(row.client.id)}
              onCopyConfig={() => row.client && onCopyConfig(row.client.id)}
              onRuntimesChanged={onRuntimesChanged}
            />
          ))}
        </ul>
      </div>
      <AgentWires rows={rows} rowsRef={rowsRef} tileRef={tileRef} />
      <FolderReach folderName={folderName} count={reachCount(rows)} total={rows.length} tileRef={tileRef} />
    </section>
  );
}
