import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { AGENT_CLIENTS } from '@/entities/vault-session';
import type { AgentRuntimeStatus } from '@/shared/lib/agent-chat/agent-runtimes';
import { cn } from '@/shared/lib/cn';
import { Button } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';

import type { AgentClient, McpLane, PathState } from '../model/agent-paths';
import type { ConnectFeedback } from '../model/use-folder-mcp';

/**
 * The path state by shape alone: filled open, ring one press away, dashed ring install first, bar
 * not offered. Keyed by state, so a path that opens remounts and sets its mark down from 0.6.
 */
export function PathMark({ state }: { state: PathState }) {
  return (
    <span aria-hidden className="flex size-2.5 shrink-0 items-center justify-center" data-path-mark={state}>
      <span
        key={state}
        className={cn(
          'block transition-[scale] duration-[var(--motion-base)] ease-[var(--motion-ease-place)] starting:scale-60',
          state === 'open' && 'size-2.5 rounded-full bg-[color:var(--color-status-success)]',
          state === 'ready' && 'size-2.5 rounded-full border-[1.5px] border-[color:var(--color-text-secondary)]',
          state === 'install' && 'size-2.5 rounded-full border-[1.5px] border-dashed border-[color:var(--color-text-quaternary)]',
          state === 'none' && 'h-[1.5px] w-2.5 rounded-full bg-[color:var(--color-text-quaternary)]',
        )}
      />
    </span>
  );
}

/** The registry's mark, else the bundled one for the same product, so one product wears one mark. */
export function markOf(runtime: AgentRuntimeStatus | null, client: AgentClient | null): { icon: string | null; ink: string | null } {
  if (runtime?.icon) return { icon: runtime.icon, ink: runtime.brandInk };
  const bundled = client ?? AGENT_CLIENTS.find((entry) => entry.icon === `/acp-icons/${runtime?.id}.svg`);
  return bundled ? { icon: bundled.icon, ink: runtime?.brandInk ?? bundled.brandInk } : { icon: null, ink: null };
}

/** `~/…` for a path under the home folder, so its last names stay in view. */
export function homeRelative(path: string): string {
  return path.replace(/^\/Users\/[^/]+(?=\/)/, '~');
}

/** A link out of the app, as a chip, or as `className` draws it. */
export function ExternalLink({ href, children, testId, className }: { href: string; children: ReactNode; testId?: string; className?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      className={className ?? controlClass({ shape: 'chip', size: 'md', tone: 'secondary', hoverInk: 'strong', hoverSurface: 'lift', className: 'border-transparent' })}
    >
      <span aria-hidden data-external-link-marker>
        ↗
      </span>
      {children}
    </a>
  );
}

/** The text a press runs, writes or copies. An absolute path outruns a narrow column: it wraps, as a sideways scroll would hide its end. */
export function EntryText({ children, testId = 'agents-mcp-entry', className }: { children: string; testId?: string; className?: string }) {
  return (
    <pre
      data-testid={testId}
      className={cn('atlas-scroll-quiet max-h-64 min-w-0 overflow-y-auto whitespace-pre-wrap [overflow-wrap:anywhere] rounded-chip border border-[color:var(--color-border-soft)] bg-[color:var(--color-canvas)] px-4 py-3 font-mono text-label leading-prose text-[color:var(--color-text-secondary)]', className)}
    >
      {children}
    </pre>
  );
}

/**
 * The MCP path's one press: write the config, copy a correct one over an unreadable file, or copy
 * the config for a file Atlas never writes. Null once the file holds the entry.
 */
export function McpPress({
  lane,
  agentName,
  feedback,
  testId,
  onConnect,
  onCopyFix,
  onCopyConfig,
}: {
  lane: McpLane;
  agentName: string;
  feedback: ConnectFeedback;
  testId: string;
  onConnect: () => void;
  onCopyFix: () => void;
  onCopyConfig: () => void;
}) {
  const t = useTranslations('agents.board');
  const busy = feedback === 'busy';
  const path = lane.path ?? '';
  switch (lane.action) {
    case 'connect':
      return (
        <Button
          size="md"
          title={t('mcpAction.connectTitle', { path })}
          aria-label={
            busy
              ? t('mcpAction.connectingName', { agent: agentName })
              : feedback === 'failed'
                ? t('mcpAction.retryName', { agent: agentName, path })
                : t('mcpAction.connectName', { agent: agentName, path })
          }
          busy={busy}
          busyLabel={t('mcpAction.connecting')}
          data-primary-action
          data-state={feedback}
          onClick={onConnect}
        >
          {feedback === 'failed' ? t('mcpAction.retry') : t('mcpAction.connect')}
        </Button>
      );
    case 'copyFix':
      return (
        <Button size="md" variant="outline" onClick={onCopyFix}>
          {feedback === 'copied' ? t('mcpAction.copied') : t('mcpAction.copyFix')}
        </Button>
      );
    case 'copyCommand':
      return (
        <Button size="md" data-primary-action data-testid={`${testId}-copy-command`} onClick={onCopyConfig}>
          {feedback === 'copied' ? t('mcpAction.copied') : t('mcpAction.copyCommand')}
        </Button>
      );
    case 'copyConfig':
      return (
        <Button
          size="md"
          variant="outline"
          aria-label={feedback === 'copied' ? undefined : t('mcpAction.copyConfigName', { agent: agentName, path })}
          data-testid={`${testId}-copy-config`}
          onClick={onCopyConfig}
        >
          {feedback === 'copied' ? t('mcpAction.copied') : t('mcpAction.copyConfig')}
        </Button>
      );
    case null:
      return null;
  }
}

/** An MCP path in words: the file the agent reads, then its state; a file handed over by hand says so. */
export function McpLaneLabel({ lane, agentName }: { lane: McpLane; agentName: string }) {
  const t = useTranslations('agents.board.mcp');
  const word = t(lane.reason, { agent: agentName });
  return (
    <span className="min-w-0 truncate">
      {lane.path && FILE_REASONS.has(lane.reason) ? <span className="font-mono">{lane.path} </span> : null}
      {word}
    </span>
  );
}

/** The reasons a lane names by its file: the file is the fact, the word beside it its state. */
const FILE_REASONS: ReadonlySet<McpLane['reason']> = new Set(['connected', 'written', 'missing', 'byHand', 'invalid', 'different', 'noEntry', 'linked']);
