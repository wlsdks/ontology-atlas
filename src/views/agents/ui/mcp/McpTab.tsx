import { useId, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslations } from 'use-intl';

import type { AgentClientId } from '@/entities/vault-session';
import type { VaultConnectorsState } from '@/features/mcp-connectors';
import { cn } from '@/shared/lib/cn';
import { FOLDED_AWAY, useFoldedList } from '@/shared/lib/navigation/use-folded-list';
import { RowButton } from '@/shared/ui';
import { TermHint } from '@/shared/ui/hints/term-hint';
import { PageListButton } from '@/shared/ui/layout/page-list-button';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { PAGE_LEDE } from '@/shared/ui/tokens/page-frame';

import type { AgentRow } from '../../model/agent-paths';
import type { ConnectFeedback } from '../../model/use-folder-mcp';
import { markOf, McpLaneLabel, PathMark } from '../agent-actions';
import { ConnectorsSection, FolderServerBand, SECTION_HEADING, type ServerFacts } from './FolderServer';
import { McpClientDetail, type EntryOnDisk } from './McpClientDetail';

/**
 * The MCP tab: the folder's own server, the agents whose terminal can reach it through one config
 * file each (a list and the chosen one's detail), and the outside servers the in-app chat uses.
 */
export function McpTab({
  rows,
  handle,
  connectors,
  lastReadAt,
  onCheck,
  checking,
  server,
  feedback,
  onConnect,
  onDisconnect,
  onCopyFix,
  onCopyConfig,
  configTextOf,
  entryOnDisk,
  startFolder,
  listSeat,
}: {
  listSeat: HTMLElement | null;
  /** One row per MCP config target, in `AGENT_CLIENTS` order. */
  rows: readonly AgentRow[];
  handle: FileSystemDirectoryHandle | null;
  connectors: VaultConnectorsState;
  lastReadAt: number | null;
  /** Reads the folder's connection files and looks for the agents again. */
  onCheck: () => void;
  checking: boolean;
  server: ServerFacts;
  feedback: Partial<Record<AgentClientId, ConnectFeedback>>;
  onConnect: (client: AgentClientId) => void;
  /** Takes the entry out of `.mcp.json`, the one file Atlas also unwrites. */
  onDisconnect: () => void;
  onCopyFix: (client: AgentClientId) => void;
  onCopyConfig: (client: AgentClientId) => void;
  /** The entry Connect writes or a copy hands over; null until the app's server is found. */
  configTextOf: (client: AgentClientId) => string | null;
  /** The folder an agent is started in to reach this one. */
  startFolder: string | null;
  /** The entry `.mcp.json` holds now. */
  entryOnDisk: EntryOnDisk | null;
}) {
  const t = useTranslations('agents');
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = rows.find((row) => row.id === selectedId) ?? rows[0] ?? null;
  const list = useFoldedList(Boolean(selected?.client), '[data-agent-row]');
  const listId = useId();
  // An agent connected by a command keeps it in its own settings, so no count here could be true.
  const connected = rows.some((row) => row.mcp.reason === 'byCommand') ? null : rows.filter((row) => row.mcp.state === 'open').length;
  return (
    <div className="grid min-w-0 content-start gap-8">
      {listSeat ? createPortal(<PageListButton list={list} controls={listId} name="agents" count={rows.length} />, listSeat) : null}
      <div className="grid min-w-0 gap-4">
        <p data-testid="agents-lede" className={cn(PAGE_LEDE, 'flex max-w-[var(--measure-prose)] items-center gap-1.5')}>
          {t('mcp.lede')} <TermHint term="mcp" />
        </p>
        <FolderServerBand handle={handle} connectedCount={connected} lastReadAt={lastReadAt} onCheck={onCheck} checking={checking} server={server} />
      </div>

      <section aria-labelledby="agents-mcp-clients-heading" className="grid min-w-0 gap-3">
        <h2 id="agents-mcp-clients-heading" className={SECTION_HEADING}>
          {t('mcp.clientsTitle')}
          {connected === null ? null : (
            <span className="text-label leading-label font-normal tabular-nums text-[color:var(--color-text-quaternary)]">
              {t('mcp.clientsCount', { count: connected, total: rows.length })}
            </span>
          )}
        </h2>
        <div
          data-testid="agents-mcp"
          className="grid min-w-0 overflow-hidden rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] grid-cols-[minmax(17.5rem,22.5rem)_minmax(0,1fr)] @max-fold/page:grid-cols-1"
        >
          <div id={listId} onClickCapture={list.onClickCapture} className={cn('flex min-w-0 flex-col border-[color:var(--color-border-soft)] border-r @max-fold/page:border-r-0', !list.isShown && FOLDED_AWAY)}>
            <ul aria-label={t('mcp.clientsTitle')} className="grid content-start gap-px p-2">
              {rows.map((row) => (
                <li key={row.id}>
                  <ClientRow row={row} selected={row.id === selected?.id} onSelect={() => setSelectedId(row.id)} />
                </li>
              ))}
            </ul>
            <p className="mx-2 border-t border-[color:var(--color-border-soft)] px-2.5 pt-4 pb-4 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)] block">
              {t('mcp.othersNote')}
            </p>
          </div>
          {selected?.client ? (
            <McpClientDetail
              className={list.isShown ? FOLDED_AWAY : undefined}
              key={selected.id}
              row={selected}
              client={selected.client}
              feedback={feedback[selected.client.id] ?? 'idle'}
              onConnect={() => selected.client && onConnect(selected.client.id)}
              entryOnDisk={selected.client.id === 'claude-code' ? entryOnDisk : null}
              onDisconnect={onDisconnect}
              onCopyFix={() => selected.client && onCopyFix(selected.client.id)}
              onCopyConfig={() => selected.client && onCopyConfig(selected.client.id)}
              configText={configTextOf(selected.client.id)}
              startFolder={startFolder}
            />
          ) : null}
        </div>
      </section>

      <ConnectorsSection handle={handle} connectors={connectors} />
    </div>
  );
}

function ClientRow({ row, selected, onSelect }: { row: AgentRow; selected: boolean; onSelect: () => void }) {
  const mark = markOf(row.runtime, row.client);
  return (
    <RowButton
      size="lg"
      active={selected}
      hoverSurface="lift"
      hoverInk="strong"
      aria-current={selected || undefined}
      data-testid={`agents-row-${row.id}`}
      data-agent-row={row.id}
      data-path-state={row.mcp.state}
      onClick={onSelect}
      className="w-full justify-start gap-3 text-left"
    >
      <VendorMark src={mark.icon} ink={mark.ink} />
      <span className="grid min-w-0 flex-1">
        <span className="truncate text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">{row.label}</span>
        <span className="flex min-w-0 items-center gap-1.5 text-label leading-label text-[color:var(--color-text-tertiary)]"
        >
          <PathMark state={row.mcp.state} />
          <McpLaneLabel lane={row.mcp} agentName={row.label} />
        </span>
      </span>
    </RowButton>
  );
}
