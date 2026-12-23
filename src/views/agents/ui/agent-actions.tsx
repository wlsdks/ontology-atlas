import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { AGENT_CLIENTS } from '@/entities/vault-session';
import type { AcpRuntimeStatus } from '@/shared/lib/agent-chat/tauri-acp';
import { cn } from '@/shared/lib/cn';
import { Button, buttonVariants } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';

import type { AgentClient, ChatLane, McpLane, PathState } from '../model/agent-paths';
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
export function markOf(runtime: AcpRuntimeStatus | null, client: AgentClient | null): { icon: string | null; ink: string | null } {
  if (runtime?.icon) return { icon: runtime.icon, ink: runtime.brandInk };
  const bundled = client ?? AGENT_CLIENTS.find((entry) => entry.icon === `/acp-icons/${runtime?.id}.svg`);
  return bundled ? { icon: bundled.icon, ink: runtime?.brandInk ?? bundled.brandInk } : { icon: null, ink: null };
}

/** A link out of the app; `button` when it is the step's own press, so it reads as one. */
export function ExternalLink({
  href,
  children,
  testId,
  button = false,
}: {
  href: string;
  children: ReactNode;
  testId?: string;
  button?: boolean;
}) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      className={
        button
          ? buttonVariants({ variant: 'outline', size: 'md' })
          : controlClass({ shape: 'chip', size: 'md', tone: 'secondary', hoverInk: 'strong', hoverSurface: 'lift', className: 'border-transparent' })
      }
    >
      <span aria-hidden data-external-link-marker>
        ↗
      </span>
      {children}
    </a>
  );
}

/**
 * The chat path's one press, by what stands in its way: open the chat, install, or run the check
 * that installs what the app owns; the setup card holds the press for an agent Atlas sets up
 * itself. Null when no press moves the agent forward.
 */
export function ChatPress({
  lane,
  runtimeId,
  agentName,
  website,
  onOpenChat,
  doctor,
}: {
  lane: ChatLane;
  runtimeId: string;
  agentName: string;
  website: string | null;
  onOpenChat: (runtimeId: string) => void;
  doctor: { scan: () => void; scanning: boolean };
}) {
  const t = useTranslations('agents.board');
  switch (lane.action) {
    case 'chat':
      return (
        <Button
          size="md"
          aria-label={t('chatAction.chatName', { agent: agentName })}
          data-testid={`app-settings-runtime-chat-${runtimeId}`}
          data-primary-action
          onClick={() => onOpenChat(runtimeId)}
        >
          {t('chatAction.chat')}
        </Button>
      );
    case 'install':
    case 'check':
      return (
        <Button
          size="md"
          disabled={doctor.scanning}
          onClick={doctor.scan}
          data-testid={`app-settings-runtime-${lane.action === 'install' ? 'install-here' : 'check'}-${runtimeId}`}
        >
          {t(`chatAction.${lane.action}`)}
        </Button>
      );
    case 'setUp':
      // The setup card stands in the lane's place and holds its own press.
      return null;
    case 'signInGuide':
    case 'installGuide':
      return website ? (
        <ExternalLink href={website} testId="app-settings-runtime-install" button>
          {t(`chatAction.${lane.action}`)}
        </ExternalLink>
      ) : null;
    case null:
      return null;
  }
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
          aria-disabled={busy || undefined}
          aria-busy={busy || undefined}
          data-primary-action
          data-state={feedback}
          onClick={busy ? undefined : onConnect}
        >
          {busy ? t('mcpAction.connecting') : feedback === 'failed' ? t('mcpAction.retry') : t('mcpAction.connect')}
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
const FILE_REASONS: ReadonlySet<McpLane['reason']> = new Set(['connected', 'written', 'missing', 'byHand', 'invalid', 'noEntry']);
