import { useRef, useState, type ReactNode } from 'react';
import { Plus } from 'lucide-react';
import { useFormatter, useNow, useTranslations } from 'use-intl';

import { AgentSetupSection, buildMcpFirstCallsPacket } from '@/widgets/app-settings-menu';
import { OpenVaultCta } from '@/features/docs-vault-local';
import { ConnectorsPanel, type VaultConnectorsState } from '@/features/mcp-connectors';
import { useCopyFeedback } from '@/shared/lib/clipboard/use-copy-feedback';
import { getTauriVaultRootPath } from '@/shared/lib/vault-folder/native-vault/tauri-vault-runtime';
import { Chip } from '@/shared/ui';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

const CARD = 'grid min-w-0 content-start gap-2.5 rounded-panel border border-[color:var(--color-border-soft)] bg-[color:var(--color-panel)] px-4 py-3.5';
const CARD_HEADING = 'flex min-w-0 items-baseline justify-between gap-3 text-body leading-body font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]';

/** The folder's own facts beside the board: the MCP server agents reach, and the outside servers in-app chats use. */
export function FolderSide({
  handle,
  connectors,
  connectedCount,
  lastReadAt,
  server,
}: {
  handle: FileSystemDirectoryHandle | null;
  connectors: VaultConnectorsState;
  connectedCount: number;
  lastReadAt: number | null;
  server: ServerFacts;
}) {
  return (
    <>
      <FolderServerCard handle={handle} connectedCount={connectedCount} lastReadAt={lastReadAt} server={server} />
      <ConnectorsCard handle={handle} connectors={connectors} />
    </>
  );
}

/** Whether the bundled MCP server can be launched, and the diagnosis when it cannot. */
interface ServerFacts {
  state: 'pending' | 'ready' | 'missing';
  reason: string | null;
}

function FolderServerCard({
  handle,
  connectedCount,
  lastReadAt,
  server,
}: {
  handle: FileSystemDirectoryHandle | null;
  connectedCount: number;
  lastReadAt: number | null;
  server: ServerFacts;
}) {
  const t = useTranslations('agents.board.server');
  const format = useFormatter();
  const now = useNow({ updateInterval: 60_000 });
  const { state: copyState, copy } = useCopyFeedback();
  const vaultPath = (handle ? getTauriVaultRootPath(handle) : null) ?? null;
  return (
    <section data-testid="agents-folder-server" aria-labelledby="agents-folder-server-heading" className={CARD}>
      <h2 id="agents-folder-server-heading" className={CARD_HEADING}>
        <span className="min-w-0 truncate">{t('title')}</span>
        <span className="shrink-0 text-label leading-label font-normal text-[color:var(--color-text-quaternary)]">{t('badge')}</span>
      </h2>
      {handle ? (
        <>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-3 gap-y-1.5 text-label leading-label">
            <Fact label={t('folder')}>
              <span className="font-mono">{vaultPath ? homeRelative(vaultPath) : handle.name}</span>
            </Fact>
            {server.state === 'pending' ? null : (
              <Fact label={t('server')}>{server.state === 'ready' ? t('serverReady') : t('serverMissing')}</Fact>
            )}
            {lastReadAt ? (
              <Fact label={t('checked')}>
                {t('checkedValue', { when: format.relativeTime(lastReadAt, now), count: connectedCount })}
              </Fact>
            ) : null}
          </dl>
          {server.state === 'missing' && server.reason ? (
            <p role="status" className="break-keep text-label leading-prose text-[color:var(--color-status-warning)]">
              {server.reason}
            </p>
          ) : null}
          <div className="flex min-w-0 flex-wrap items-center gap-2">
            <AgentSetupSection checkOnlyLabel={t('checkAgain')} />
            <Chip
              size="sm"
              tone="default"
              hoverInk="strong"
              className="border-transparent"
              data-testid="agents-mcp-proof-copy"
              onClick={() => void copy(buildMcpFirstCallsPacket(handle.name, vaultPath))}
            >
              {copyState === 'copied' ? t('proofCopied') : t('copyProof')}
            </Chip>
          </div>
        </>
      ) : (
        <>
          <p className="break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">{t('noFolder')}</p>
          <div>
            <OpenVaultCta testId="agents-open-vault" variant="outline" />
          </div>
        </>
      )}
    </section>
  );
}

function Fact({ label, children }: { label: string; children: ReactNode }) {
  return (
    <>
      <dt className="text-[color:var(--color-text-tertiary)]">{label}</dt>
      <dd className="min-w-0 truncate text-right text-[color:var(--color-text-primary)]">{children}</dd>
    </>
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
function ConnectorsCard({ handle, connectors }: { handle: FileSystemDirectoryHandle | null; connectors: VaultConnectorsState }) {
  const t = useTranslations('agents.board.connectors');
  const tConnectors = useTranslations('connectors');
  const addOpenerRef = useRef<HTMLButtonElement | null>(null);
  const [addOpenRequest, setAddOpenRequest] = useState(0);
  const listed = handle !== null && connectors.status === 'ready' && connectors.connectors.length > 0;
  return (
    <section id="mcp-connectors" aria-labelledby="mcp-connectors-heading" className="grid min-w-0 content-start gap-2">
      <div className="flex min-h-6 min-w-0 items-center justify-between gap-3 px-1">
        <h2 id="mcp-connectors-heading" className={CARD_HEADING}>
          <span className="min-w-0 truncate">{t('title')}</span>
        </h2>
        <span className="flex shrink-0 items-center gap-2">
          {connectors.status === 'ready' ? (
            <span className="text-label leading-label tabular-nums text-[color:var(--color-text-quaternary)]">{connectors.connectors.length}</span>
          ) : null}
          {listed ? (
            <Chip
              ref={addOpenerRef}
              size="sm"
              tone="secondary"
              hoverSurface="lift"
              data-testid="connectors-add-open"
              onClick={() => setAddOpenRequest((count) => count + 1)}
            >
              <Plus size={ICON_SIZE.sm} aria-hidden />
              {tConnectors('addOpen')}
            </Chip>
          ) : null}
        </span>
      </div>
      <ConnectorsPanel
        handle={handle}
        store={connectors}
        addOpenRequest={addOpenRequest}
        externalAddOpener={addOpenerRef}
        countInHeading
      />
    </section>
  );
}
