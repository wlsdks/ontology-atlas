import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Chip } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';

import type { ChatLane as ChatLaneModel, McpLane as McpLaneModel, PathState } from '../model/agent-paths';
import type { ConnectFeedback } from '../model/use-folder-mcp';

const NODE_GUIDE_URL = 'https://nodejs.org/en/download';
const UV_GUIDE_URL = 'https://docs.astral.sh/uv/getting-started/installation/';

/**
 * A lane: the path's shape, one short state, and at most one action, beside the state from 2000px
 * and under it below. The grid keeps the shape in its own 10px column so states align by row.
 */
function Lane({
  state,
  testId,
  label,
  mono = false,
  children,
}: {
  state: PathState;
  testId: string;
  label: ReactNode;
  mono?: boolean;
  children?: ReactNode;
}) {
  return (
    <div
      data-testid={testId}
      data-path-state={state}
      className="grid min-w-0 grid-cols-[10px_minmax(0,1fr)] items-center gap-x-2 gap-y-1 min-[125rem]:grid-cols-[10px_minmax(0,1fr)_auto] min-[125rem]:gap-x-3"
    >
      <PathMark state={state} />
      <span
        className={cn(
          'min-w-0 truncate text-label leading-label',
          state === 'none' ? 'text-[color:var(--color-text-quaternary)]' : 'text-[color:var(--color-text-secondary)]',
          mono && 'font-mono',
        )}
      >
        {label}
      </span>
      {children ? <div className="col-start-2 flex min-w-0 items-center gap-2 min-[125rem]:col-start-3 min-[125rem]:justify-end">{children}</div> : null}
    </div>
  );
}

/**
 * The path state by shape alone: filled open, ring one press away, dashed ring install first, bar
 * not offered. Keyed by state, so a lane that opens remounts and sets its mark down from 0.6.
 */
export function PathMark({ state }: { state: PathState }) {
  return (
    <span aria-hidden className="flex size-2.5 items-center justify-center" data-path-mark={state}>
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

const ACTION_SIZE = 'sm' as const;

function GuideLink({ href, children, testId }: { href: string; children: ReactNode; testId?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      className={controlClass({ shape: 'chip', size: ACTION_SIZE, tone: 'secondary', hoverInk: 'strong', className: 'border-transparent' })}
    >
      <span aria-hidden data-external-link-marker>
        ↗
      </span>
      {children}
    </a>
  );
}

export function ChatLane({
  lane,
  runtimeId,
  website,
  primary,
  testId,
  onOpenChat,
  doctor,
}: {
  lane: ChatLaneModel;
  runtimeId: string | null;
  website: string | null;
  primary: boolean;
  testId: string;
  onOpenChat: (runtimeId: string) => void;
  doctor: { signIn: () => void; signingIn: boolean; scan: () => void; scanning: boolean };
}) {
  const t = useTranslations('agents.board');
  let action: ReactNode = null;
  if (runtimeId && lane.action === 'chat') {
    action = (
      <Chip
        size={ACTION_SIZE}
        tone={primary ? 'onAccent' : 'secondary'}
        hoverInk={primary ? undefined : 'strong'}
        data-testid={`app-settings-runtime-chat-${runtimeId}`}
        data-primary-action={primary || undefined}
        onClick={() => onOpenChat(runtimeId)}
      >
        {t('chatAction.chat')}
      </Chip>
    );
  } else if (lane.action === 'signIn') {
    action = (
      <Chip size={ACTION_SIZE} tone="secondary" hoverInk="strong" disabled={doctor.signingIn} onClick={doctor.signIn} data-testid={runtimeId ? `app-settings-runtime-sign-in-${runtimeId}` : undefined}>
        {doctor.signingIn ? t('chatAction.signingIn') : t('chatAction.signIn')}
      </Chip>
    );
  } else if (lane.action === 'install') {
    action = (
      <Chip size={ACTION_SIZE} tone="secondary" hoverInk="strong" disabled={doctor.scanning} onClick={doctor.scan} data-testid={runtimeId ? `app-settings-runtime-install-here-${runtimeId}` : undefined}>
        {t('chatAction.install')}
      </Chip>
    );
  } else if ((lane.action === 'signInGuide' || lane.action === 'installGuide') && website) {
    action = (
      <GuideLink href={website} testId="app-settings-runtime-install">
        {t(`chatAction.${lane.action}`)}
      </GuideLink>
    );
  } else if (lane.action === 'nodeGuide' || lane.action === 'uvGuide') {
    action = <GuideLink href={lane.action === 'nodeGuide' ? NODE_GUIDE_URL : UV_GUIDE_URL}>{t(`chatAction.${lane.action}`)}</GuideLink>;
  }
  return (
    <Lane state={lane.state} testId={testId} label={t(`chat.${lane.reason}`)}>
      {action}
    </Lane>
  );
}

export function McpLane({
  lane,
  primary,
  feedback,
  testId,
  onConnect,
  onCopyFix,
}: {
  lane: McpLaneModel;
  primary: boolean;
  feedback: ConnectFeedback;
  testId: string;
  onConnect: () => void;
  onCopyFix: () => void;
}) {
  const t = useTranslations('agents.board');
  const pathLabel = lane.path && (lane.reason === 'connected' || lane.reason === 'missing' || lane.reason === 'unread' || lane.reason === 'invalid');
  const suffix = lane.reason === 'unread' || lane.reason === 'connected' ? null : t(`mcp.${lane.reason}`);
  const label = pathLabel ? (
    <>
      <span className="font-mono">{lane.path}</span>
      {lane.reason === 'missing' || lane.reason === 'invalid' ? <span className="font-sans"> {suffix}</span> : null}
    </>
  ) : (
    suffix
  );
  const busy = feedback === 'busy';
  return (
    <div className="grid min-w-0 gap-1">
      <Lane state={lane.state} testId={testId} label={label}>
        {lane.action === 'connect' ? (
          <Chip
            size={ACTION_SIZE}
            tone={primary ? 'onAccent' : 'secondary'}
            hoverInk={primary ? undefined : 'strong'}
            title={lane.path ? t('mcpAction.connectTitle', { path: lane.path }) : undefined}
            aria-label={lane.path ? t('mcpAction.connectTitle', { path: lane.path }) : undefined}
            aria-disabled={busy || undefined}
            aria-busy={busy || undefined}
            data-primary-action={primary || undefined}
            data-state={feedback}
            onClick={busy ? undefined : onConnect}
          >
            {busy ? t('mcpAction.connecting') : feedback === 'failed' ? t('mcpAction.retry') : t('mcpAction.connect')}
          </Chip>
        ) : lane.action === 'copyFix' ? (
          <Chip size={ACTION_SIZE} tone="secondary" hoverInk="strong" onClick={onCopyFix}>
            {feedback === 'copied' ? t('mcpAction.copied') : t('mcpAction.copyFix')}
          </Chip>
        ) : lane.reason === 'connected' ? (
          <span className="text-label leading-label text-[color:var(--color-text-quaternary)]">{t('mcp.connected')}</span>
        ) : null}
      </Lane>
      {feedback === 'failed' && lane.action === 'connect' ? (
        <p role="alert" className="pl-[18px] text-label leading-label text-[color:var(--color-danger-text)]">
          {t('mcpAction.failed')}
        </p>
      ) : null}
    </div>
  );
}
