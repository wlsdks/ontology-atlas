import { FileCode2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { McpEntryOnDisk } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';

import type { AgentClient, AgentRow } from '../../model/agent-paths';
import type { ConnectFeedback } from '../../model/use-folder-mcp';
import { ExternalLink, markOf, McpPress, PathMark } from '../agent-actions';

const LARGE_MARK = '[&_[data-vendor-mark]]:size-14 [&_[data-vendor-mark]]:rounded-card [&_[data-vendor-mark-ink]]:size-8';

/** The entry read from the file; `edited` when it is not the one Atlas writes now. */
export type EntryOnDisk = McpEntryOnDisk & { edited: boolean };

/** Found on this computer: a config that holds the entry reaches nobody while the agent is absent. */
function isOnThisComputer(row: AgentRow): boolean {
  const state = row.runtime?.state;
  return state === 'ready' || state === 'login-needed' || state === 'login-unknown';
}

/**
 * One agent's MCP path, drawn as the file it reads: its path and state, the one press, and
 * under it the exact entry the press writes, takes out or copies.
 */
export function McpClientDetail({
  row,
  client,
  feedback,
  configText,
  startFolder,
  entryOnDisk,
  onConnect,
  onDisconnect,
  onCopyFix,
  onCopyConfig,
}: {
  row: AgentRow;
  client: AgentClient;
  feedback: ConnectFeedback;
  /** The entry this agent's file gets; null until the app's server is found. */
  configText: string | null;
  /** The folder the agent is started in to reach this one; null where Atlas does not know it. */
  startFolder: string | null;
  /** What Disconnect takes out; null for a file Atlas does not take its entry out of. */
  entryOnDisk: EntryOnDisk | null;
  onConnect: () => void;
  onDisconnect: () => void;
  onCopyFix: () => void;
  onCopyConfig: () => void;
}) {
  const t = useTranslations('agents');
  const tFailure = useTranslations('failures');
  const lane = row.mcp;
  const mark = markOf(row.runtime, client);
  const writable = lane.action !== 'copyConfig' && lane.reason !== 'byHand';
  const present = isOnThisComputer(row);
  const written = lane.reason === 'connected' || lane.reason === 'written';
  const held = written ? entryOnDisk : null;
  return (
    <article
      aria-labelledby="agents-mcp-detail-name"
      data-testid={`agents-lane-mcp-${row.id}`}
      data-path-state={lane.state}
      className="grid w-full min-w-0 content-start gap-6 px-6 py-8 xl:px-10"
    >
      <header className="flex min-w-0 flex-wrap items-center gap-x-5 gap-y-3">
        {/* The name takes the width it needs, so the presses drop under it before it is cut. */}
        <div className="flex min-w-0 grow items-center gap-x-5">
          <span className={cn('flex shrink-0', LARGE_MARK)}>
            <VendorMark src={mark.icon} ink={mark.ink} />
          </span>
          <div className="grid min-w-0 flex-1 gap-1.5">
            <h3
              id="agents-mcp-detail-name"
              className="break-keep [overflow-wrap:anywhere] text-display leading-display font-[var(--font-weight-signature)] tracking-[var(--tracking-display)] text-[color:var(--color-text-primary)]"
            >
              {row.label}
            </h3>
            <p className="flex min-w-0 items-center gap-2 text-body leading-body text-[color:var(--color-text-secondary)]">
              <PathMark state={lane.state} />
              <span className="min-w-0 break-keep">{lane.reason === 'missing' ? t('mcp.notConnected') : t(`board.mcp.${lane.reason}`, { agent: row.label })}</span>
            </p>
          </div>
        </div>
        <ExternalLink href={client.docsUrl}>{t('mcp.docs')}</ExternalLink>
      </header>

      {lane.reason === 'byCommand' && configText ? (
        <section
          aria-label={t('board.mcpAction.copyCommand')}
          data-testid="agents-mcp-command"
          className="grid min-w-0 gap-4 rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)] px-5 py-5"
        >
          <p className="max-w-[var(--measure-prose)] break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
            {startFolder ? t('mcp.commandLede', { agent: row.label, project: startFolder }) : t('mcp.commandLedeAnyFolder', { agent: row.label })}
          </p>
          <EntryText>{configText}</EntryText>
          <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
            <McpPress
              lane={lane}
              agentName={row.label}
              feedback={feedback}
              testId={`agents-lane-mcp-${row.id}`}
              onConnect={onConnect}
              onCopyFix={onCopyFix}
              onCopyConfig={onCopyConfig}
            />
            <p className="min-w-0 break-keep text-label leading-prose text-[color:var(--color-text-tertiary)]">
              {client.id === 'codex' ? t('mcp.commandScopeCodex') : t('mcp.commandScopeClaude')}
            </p>
          </div>
        </section>
      ) : null}

      {lane.path ? (
        <section
          aria-labelledby="agents-mcp-file-path"
          data-testid="agents-mcp-file"
          className="grid min-w-0 overflow-hidden rounded-card border border-[color:var(--color-border-soft)] bg-[color:var(--color-overlay-1)]"
        >
          <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1 border-b border-[color:var(--color-border-soft)] px-5 py-3.5">
            <FileCode2 size={ICON_SIZE.sm} aria-hidden className="shrink-0 text-[color:var(--color-text-tertiary)]" />
            <span className="sr-only">{t('mcp.file')}</span>
            <code id="agents-mcp-file-path" className="min-w-0 truncate font-mono text-body leading-body text-[color:var(--color-text-primary)]">
              {lane.path}
            </code>
          </div>
          <div className="grid min-w-0 gap-4 px-5 py-5">
            <p className="max-w-[var(--measure-prose)] break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
              {lane.reason === 'noEntry' ? t(client.id === 'codex' ? 'mcp.fileOthersToml' : 'mcp.fileOthers') : !writable ? t('mcp.fileByHand') : held ? t('mcp.fileWritten') : t('mcp.fileWritable')}
              {held && !held.blocked ? ` ${t(held.alone ? 'mcp.disconnectTakesFile' : 'mcp.disconnectTakesEntry')}` : null}
            </p>
            {held?.blocked || held?.edited ? (
              <p data-testid="agents-mcp-entry-note" className="max-w-[var(--measure-prose)] break-keep text-body leading-prose text-[color:var(--color-text-primary)]">
                {held.blocked ? tFailure(held.blocked) : t('mcp.entryEdited')}
              </p>
            ) : null}
            <div className="flex min-w-0 flex-wrap items-center gap-x-4 gap-y-2">
              <McpPress
                lane={lane}
                agentName={row.label}
                feedback={feedback}
                testId={`agents-lane-mcp-${row.id}`}
                onConnect={onConnect}
                onCopyFix={onCopyFix}
                onCopyConfig={onCopyConfig}
              />
              {held && !held.blocked ? (
                <Button
                  size="md"
                  variant="outline"
                  data-testid={`agents-lane-mcp-${row.id}-disconnect`}
                  aria-disabled={feedback === 'busy' || undefined}
                  aria-busy={feedback === 'busy' || undefined}
                  onClick={feedback === 'busy' ? undefined : onDisconnect}
                >
                  {t('mcp.disconnect')}
                </Button>
              ) : null}
              {written && startFolder ? (
                <p className="break-keep text-body leading-prose text-[color:var(--color-text-secondary)]">
                  {present ? t('mcp.restartNote', { agent: row.label, folder: startFolder }) : t('mcp.absentNote', { agent: row.label })}
                </p>
              ) : null}
            </div>
            {feedback === 'failed' && lane.action === 'connect' ? (
              <p role="alert" className="text-label leading-label text-[color:var(--color-danger-text)]">
                {t('board.mcpAction.failed')}
              </p>
            ) : null}
            {configText ? (
              <figure className="grid min-w-0 gap-2">
                <figcaption className="text-label leading-label text-[color:var(--color-text-tertiary)]">
                  {lane.reason === 'noEntry' ? t('mcp.entryToAdd') : held ? t('mcp.entryOnDisk') : writable ? t('mcp.entryToWrite') : t('mcp.entryToPaste')}
                </figcaption>
                <EntryText>{held?.shown ?? configText}</EntryText>
              </figure>
            ) : null}
          </div>
        </section>
      ) : null}
    </article>
  );
}

/** The text a press writes or copies. An absolute path outruns a narrow detail column: it wraps, as a sideways scroll would hide its end. */
function EntryText({ children }: { children: string }) {
  return (
    <pre
      data-testid="agents-mcp-entry"
      className="atlas-scroll-quiet max-h-64 min-w-0 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-4 py-3 font-mono text-label leading-prose text-[color:var(--color-text-secondary)]"
    >
      {children}
    </pre>
  );
}
