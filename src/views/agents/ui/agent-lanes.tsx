import type { ReactNode } from 'react';
import { useTranslations } from 'use-intl';

import { cn } from '@/shared/lib/cn';
import { Chip } from '@/shared/ui';
import { controlClass } from '@/shared/ui/control-class';

import type { ChatLane as ChatLaneModel, McpLane as McpLaneModel, PathState } from '../model/agent-paths';
import type { ConnectFeedback } from '../model/use-folder-mcp';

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

/**
 * Every press on a row but its main one: no border and no fill, so a row leads with one filled
 * action at most and the lanes' other steps read as text that answers a press.
 */
const QUIET = {
  tone: 'secondary',
  hoverInk: 'strong',
  hoverSurface: 'lift',
  // Pulled back by its inset, so its words start where the lane's state starts.
  className: 'border-transparent -ml-2 min-[125rem]:ml-0',
} as const;

/** The row's main press when it is one, else a quiet one. */
function pressStyle(primary: boolean) {
  return primary ? ({ tone: 'onAccent' } as const) : QUIET;
}

function GuideLink({ href, children, testId }: { href: string; children: ReactNode; testId?: string }) {
  return (
    <a
      href={href}
      target="_blank"
      rel="noopener noreferrer"
      data-testid={testId}
      className={controlClass({ shape: 'chip', size: ACTION_SIZE, ...QUIET })}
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
  agentName,
  runtimeId,
  website,
  primary,
  testId,
  onOpenChat,
  doctor,
}: {
  lane: ChatLaneModel;
  agentName: string;
  runtimeId: string | null;
  website: string | null;
  primary: boolean;
  testId: string;
  onOpenChat: (runtimeId: string) => void;
  /** `controls` is the connection check and reconnect, drawn on a row whose runtime the app guards. */
  doctor: { signIn: () => void; signingIn: boolean; scan: () => void; scanning: boolean; controls: ReactNode };
}) {
  const t = useTranslations('agents.board');
  let action: ReactNode = null;
  if (runtimeId && lane.action === 'chat') {
    action = (
      <Chip
        size={ACTION_SIZE}
        {...pressStyle(primary)}
        aria-label={t('chatAction.chatName', { agent: agentName })}
        data-testid={`app-settings-runtime-chat-${runtimeId}`}
        data-primary-action={primary || undefined}
        onClick={() => onOpenChat(runtimeId)}
      >
        {t('chatAction.chat')}
      </Chip>
    );
  } else if (lane.action === 'signIn') {
    action = (
      <Chip size={ACTION_SIZE} {...QUIET} disabled={doctor.signingIn} onClick={doctor.signIn} data-testid={runtimeId ? `app-settings-runtime-sign-in-${runtimeId}` : undefined}>
        {doctor.signingIn ? t('chatAction.signingIn') : t('chatAction.signIn')}
      </Chip>
    );
  } else if (lane.action === 'install' || lane.action === 'check') {
    action = (
      <Chip
        size={ACTION_SIZE}
        {...QUIET}
        disabled={doctor.scanning}
        onClick={doctor.scan}
        data-testid={runtimeId ? `app-settings-runtime-${lane.action === 'install' ? 'install-here' : 'check'}-${runtimeId}` : undefined}
      >
        {t(`chatAction.${lane.action}`)}
      </Chip>
    );
  } else if ((lane.action === 'signInGuide' || lane.action === 'installGuide') && website) {
    action = (
      <GuideLink href={website} testId="app-settings-runtime-install">
        {t(`chatAction.${lane.action}`)}
      </GuideLink>
    );
  }
  /* The check's own press stands in for the separate one, so one row never offers two checks. */
  const controls = lane.action === 'check' ? null : doctor.controls;
  return (
    <Lane state={lane.state} testId={testId} label={t(`chat.${lane.reason}`)}>
      {action || controls ? (
        <>
          {action}
          {controls}
        </>
      ) : null}
    </Lane>
  );
}

export function McpLane({
  lane,
  agentName,
  primary,
  feedback,
  testId,
  onConnect,
  onCopyFix,
  onCopyConfig,
}: {
  lane: McpLaneModel;
  agentName: string;
  primary: boolean;
  feedback: ConnectFeedback;
  testId: string;
  onConnect: () => void;
  onCopyFix: () => void;
  onCopyConfig: () => void;
}) {
  const t = useTranslations('agents.board');
  const showsPath = lane.path !== null && PATH_REASONS.has(lane.reason);
  const label = showsPath ? (
    <>
      <span className="font-mono">{lane.path}</span>
      {lane.reason === 'missing' || lane.reason === 'invalid' ? <span className="font-sans"> {t(`mcp.${lane.reason}`)}</span> : null}
    </>
  ) : (
    t(`mcp.${lane.reason}`)
  );
  const busy = feedback === 'busy';
  const path = lane.path ?? '';
  let action: ReactNode = null;
  if (lane.action === 'connect') {
    action = (
      <Chip
        size={ACTION_SIZE}
        {...pressStyle(primary)}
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
        data-primary-action={primary || undefined}
        data-state={feedback}
        onClick={busy ? undefined : onConnect}
      >
        {busy ? t('mcpAction.connecting') : feedback === 'failed' ? t('mcpAction.retry') : t('mcpAction.connect')}
      </Chip>
    );
  } else if (lane.action === 'copyFix') {
    action = (
      <Chip size={ACTION_SIZE} {...QUIET} onClick={onCopyFix}>
        {feedback === 'copied' ? t('mcpAction.copied') : t('mcpAction.copyFix')}
      </Chip>
    );
  } else if (lane.action === 'copyConfig') {
    action = (
      <Chip
        size={ACTION_SIZE}
        {...QUIET}
        aria-label={feedback === 'copied' ? undefined : t('mcpAction.copyConfigName', { agent: agentName, path })}
        data-testid={`${testId}-copy-config`}
        onClick={onCopyConfig}
      >
        {feedback === 'copied' ? t('mcpAction.copied') : t('mcpAction.copyConfig')}
      </Chip>
    );
  } else if (lane.reason === 'connected' || lane.reason === 'written') {
    action = <span className="text-label leading-label text-[color:var(--color-text-quaternary)]">{t(`mcp.${lane.reason}`)}</span>;
  }
  return (
    <div className="grid min-w-0 gap-1">
      <Lane state={lane.state} testId={testId} label={label}>
        {action}
      </Lane>
      {feedback === 'failed' && lane.action === 'connect' ? (
        <p role="alert" className="pl-[18px] text-label leading-label text-[color:var(--color-danger-text)]">
          {t('mcpAction.failed')}
        </p>
      ) : null}
    </div>
  );
}

/** The reasons a lane names by its file: the file is the fact, the word beside it its state. */
const PATH_REASONS: ReadonlySet<McpLaneModel['reason']> = new Set(['connected', 'written', 'missing', 'byHand', 'invalid']);
