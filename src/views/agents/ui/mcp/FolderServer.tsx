import { useRef, useState, type ReactNode } from 'react';
import { FolderSymlink, Plus } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'use-intl';

import { AgentSetupSection, buildMcpFirstCallsPacket } from '@/widgets/app-settings-menu';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { ConnectorsPanel, type VaultConnectorsState } from '@/features/mcp-connectors';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Chip, InfoHint } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

export const SECTION_HEADING =
  'flex min-w-0 items-baseline gap-2 text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

/** Whether the bundled MCP server can be launched, and the diagnosis when it cannot. */
export interface ServerFacts {
  state: 'pending' | 'ready' | 'missing';
  reason: string | null;
}

/**
 * The folder's own MCP server, one band across the tab: what every agent below connects to, where
 * it lives, when the connections were last read, and the check that reads them again.
 */
export function FolderServerBand({
  handle,
  connectedCount,
  lastReadAt,
  onCheck,
  checking,
  server,
}: {
  handle: FileSystemDirectoryHandle | null;
  /** Null when no count can be read back, and only the time of the read is shown. */
  connectedCount: number | null;
  lastReadAt: number | null;
  onCheck: () => void;
  checking: boolean;
  server: ServerFacts;
}) {
  const t = useTranslations('agents.board.server');
  const tServer = useTranslations('docsVault.agentSetup');
  const tConnect = useTranslations('agentConnect');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  // The clock ticks once a minute, so a read it has not caught up with is "just now", never ahead of it.
  const when = lastReadAt === null ? null : now.getTime() - lastReadAt < 60_000 ? t('justNow') : format.relativeTime(lastReadAt, now);
  const { state: copyState, copy } = useCopyFeedback();
  const vaultPath = (handle ? getTauriVaultRootPath(handle) : null) ?? null;
  return (
    <section
      data-testid="agents-folder-server"
      aria-labelledby="agents-folder-server-heading"
      className="grid min-w-0 grid-cols-[auto_minmax(0,1fr)] items-center gap-x-4 gap-y-3 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-5 py-4 xl:grid-cols-[auto_minmax(0,1fr)_auto]"
    >
      <span
        aria-hidden
        className="flex size-10 items-center justify-center rounded-card border border-[color:var(--color-border-strong)] bg-[color:var(--color-overlay-2)] text-[color:var(--color-text-secondary)]"
      >
        <FolderSymlink size={ICON_SIZE.md} />
      </span>
      <div className="grid min-w-0 gap-1">
        <div className="flex min-w-0 items-center gap-1.5">
          <h2 id="agents-folder-server-heading" className={SECTION_HEADING}>
            <span className="min-w-0 truncate">{t('title')}</span>
            <span className="shrink-0 text-label leading-label font-normal text-[color:var(--color-text-quaternary)]">{t('badge')}</span>
          </h2>
          {/* What connecting starts: the server's lifetime and traffic, said where the server is named. */}
          <InfoHint label={tServer('serverHintLabel')} align="left">
            <p data-testid="agent-connect-server-line" className="break-keep text-label leading-prose text-[color:var(--color-text-secondary)]">
              {tConnect('serverLine')}
            </p>
          </InfoHint>
        </div>
        {handle ? (
          <dl className="flex min-w-0 flex-wrap items-baseline gap-x-5 gap-y-1 text-label leading-label">
            <Fact label={t('folder')}>
              <span className="font-mono">{vaultPath ? homeRelative(vaultPath) : handle.name}</span>
            </Fact>
            {server.state === 'pending' ? null : (
              <Fact label={t('server')}>{server.state === 'ready' ? t('serverReady') : t('serverMissing')}</Fact>
            )}
            {when ? (
              <Fact label={t('checked')}>{connectedCount === null ? when : t('checkedValue', { when, count: connectedCount })}</Fact>
            ) : null}
          </dl>
        ) : (
          <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{t('noFolder')}</p>
        )}
        {handle && server.state === 'missing' && server.reason ? (
          <p role="status" className="break-keep text-label leading-prose text-[color:var(--color-status-warning)]">
            {server.reason}
          </p>
        ) : null}
      </div>
      <div className="col-start-2 flex min-w-0 flex-wrap items-center gap-2 xl:col-start-3 xl:justify-end">
        {handle ? (
          <>
            {/* It reads the connection files, which an agent connected by a command never opens. */}
            {connectedCount === null ? null : (
              <>
                <Chip size="md" tone="secondary" hoverInk="strong" hoverSurface="lift" className="border-transparent" data-testid="agents-mcp-check" disabled={checking} onClick={onCheck}>
                  {checking ? t('checking') : t('checkAgain')}
                </Chip>
                <AgentSetupSection openerLabel={t('howToCheck')} />
              </>
            )}
            <Chip
              size="md"
              tone="secondary"
              hoverInk="strong"
              hoverSurface="lift"
              className="border-transparent"
              data-testid="agents-mcp-proof-copy"
              onClick={() => void copy(buildMcpFirstCallsPacket(handle.name, vaultPath))}
            >
              {copyState === 'copied' ? t('proofCopied') : t('copyProof')}
            </Chip>
          </>
        ) : (
          <OpenVaultCta testId="agents-open-vault" variant="outline" />
        )}
      </div>
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <div className="flex min-w-0 items-baseline gap-2">
      <dt className="shrink-0 text-[color:var(--color-text-tertiary)]">{label}</dt>
      <dd className="min-w-0 truncate text-[color:var(--color-text-secondary)]">{children}</dd>
    </div>
  );
}

/** `~/…` for a path under the home folder, so the folder's own name stays in view. */
function homeRelative(path: string): string {
  return path.replace(/^\/Users\/[^/]+(?=\/)/, '~');
}

/**
 * Outside MCP servers the in-app agent may use. The store is the page's, so the heading's count and
 * the list come from one read; `#mcp-connectors` is where `?mcp=connectors` lands.
 */
export function ConnectorsSection({ handle, connectors }: { handle: FileSystemDirectoryHandle | null; connectors: VaultConnectorsState }) {
  const t = useTranslations('agents.board.connectors');
  const tConnectors = useTranslations('connectors');
  const addOpenerRef = useRef<HTMLButtonElement | null>(null);
  const [addOpenRequest, setAddOpenRequest] = useState(0);
  const listed = handle !== null && connectors.status === 'ready' && connectors.connectors.length > 0;
  return (
    <section id="mcp-connectors" aria-labelledby="mcp-connectors-heading" className="grid min-w-0 content-start gap-3">
      <div className="flex min-h-8 min-w-0 items-center justify-between gap-3">
        <h2 id="mcp-connectors-heading" className={SECTION_HEADING}>
          <span className="min-w-0 truncate">{t('title')}</span>
          {connectors.status === 'ready' ? (
            <span className="text-label leading-label font-normal tabular-nums text-[color:var(--color-text-quaternary)]">
              {connectors.connectors.length}
            </span>
          ) : null}
        </h2>
        {listed ? (
          <Chip
            ref={addOpenerRef}
            size="md"
            tone="secondary"
            hoverSurface="lift"
            data-testid="connectors-add-open"
            onClick={() => setAddOpenRequest((count) => count + 1)}
          >
            <Plus size={ICON_SIZE.sm} aria-hidden />
            {tConnectors('addOpen')}
          </Chip>
        ) : null}
      </div>
      <ConnectorsPanel handle={handle} store={connectors} addOpenRequest={addOpenRequest} externalAddOpener={addOpenerRef} countInHeading />
    </section>
  );
}
