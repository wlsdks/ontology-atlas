import { useTranslations } from 'use-intl';

import { useAgentDoctor } from '@/features/acp-doctor';
import { isGuardedRuntime } from '@/features/acp-session';
import { AGENT_CLIENTS } from '@/entities/vault-session';
import { cn } from '@/shared/lib/cn';
import { Surface } from '@/shared/ui';
import { VendorMark } from '@/shared/ui/marks/service-marks/vendor-mark';

import { rowLineOf, type AgentRow } from '../model/agent-paths';
import type { ConnectFeedback } from '../model/use-folder-mcp';
import { ChatLane, McpLane } from './agent-lanes';

/** The 4-column row grid the column heads share, per width: lanes 168px, 200px, then half the rest each. */
export const ROW_GRID =
  'grid grid-cols-[32px_minmax(0,1fr)_168px_168px] gap-x-3 xl:grid-cols-[32px_minmax(0,1fr)_200px_200px] xl:gap-x-4 min-[125rem]:grid-cols-[32px_300px_minmax(0,1fr)_minmax(0,1fr)] min-[125rem]:gap-x-6';

/**
 * One agent and its two paths into the folder. The row's accessible name carries both states, so
 * the wires can stay out of the accessibility tree.
 */
export function AgentPathRow({
  row,
  primaryLane,
  mcpFeedback,
  onOpenChat,
  onConnect,
  onCopyFix,
  onCopyConfig,
  onRuntimesChanged,
}: {
  row: AgentRow;
  primaryLane: 'chat' | 'mcp' | null;
  mcpFeedback: ConnectFeedback;
  onOpenChat: (runtimeId: string) => void;
  onConnect: () => void;
  onCopyFix: () => void;
  onCopyConfig: () => void;
  onRuntimesChanged: () => void;
}) {
  const t = useTranslations('agents.board');
  const runtime = row.runtime;
  const doctor = useAgentDoctor(runtime?.id ?? row.id, onRuntimesChanged, { iconOnly: true });
  /* The check and reconnect belong to a runtime the app launches itself: the chat error card sends people here for them. */
  const guarded = runtime !== null && isGuardedRuntime(runtime.id, runtime.isolated);
  const mark = markOf(row);
  const mcpState = row.mcp.reason === 'byHand' ? (row.mcp.path ?? '') : `${row.mcp.path ?? ''} ${t(`mcp.${row.mcp.reason}`)}`.trim();
  return (
    <li
      data-agent-row={row.id}
      data-testid={`agents-row-${row.id}`}
      data-runtime-row-state={runtime?.state}
      aria-label={t('rowName', { name: row.label, chat: t(`chat.${row.chat.reason}`), mcp: mcpState })}
      className="border-t border-[color:var(--color-divider)] first:border-t-0"
    >
      <div
        data-testid={runtime ? `app-settings-runtime-${runtime.id}` : undefined}
        className={cn(ROW_GRID, 'min-h-[76px] items-center px-4 py-2 min-[125rem]:min-h-[84px]')}
      >
        <span className={cn('flex', row.chat.state === 'install' && row.mcp.state !== 'open' && '[&_[data-vendor-mark]]:opacity-55')}>
          <VendorMark src={mark.icon} ink={mark.ink} />
        </span>
        <span className="grid min-w-0">
          <span className="truncate text-body-lg leading-body-lg font-[var(--font-weight-emphasis)] text-[color:var(--color-text-primary)]">
            {row.label}
          </span>
          <span className="truncate text-label leading-label text-[color:var(--color-text-tertiary)] max-xl:hidden">
            {t(`line.${rowLineOf(row.chat.reason)}`)}
          </span>
        </span>
        <ChatLane
          lane={row.chat}
          agentName={row.label}
          runtimeId={runtime?.id ?? null}
          website={runtime?.website ?? null}
          primary={primaryLane === 'chat'}
          testId={`agents-lane-chat-${row.id}`}
          onOpenChat={onOpenChat}
          doctor={{
            signIn: () => void doctor.signIn(),
            signingIn: doctor.signingIn,
            scan: () => void doctor.scan(),
            scanning: doctor.scanning,
            controls: guarded ? doctor.scanButton : null,
          }}
        />
        <McpLane
          lane={row.mcp}
          agentName={row.label}
          primary={primaryLane === 'mcp'}
          feedback={mcpFeedback}
          testId={`agents-lane-mcp-${row.id}`}
          onConnect={onConnect}
          onCopyFix={onCopyFix}
          onCopyConfig={onCopyConfig}
        />
      </div>
      {guarded || row.chat.action === 'install' ? (
        <Surface open={Boolean(doctor.result)} className="min-w-0 px-4 pb-3 pl-[60px]">
          {doctor.result}
        </Surface>
      ) : null}
    </li>
  );
}

/** The registry's mark, else the bundled one for the same product, so one product wears one mark. */
function markOf(row: AgentRow): { icon: string | null; ink: string | null } {
  if (row.runtime?.icon) return { icon: row.runtime.icon, ink: row.runtime.brandInk };
  const client = row.client ?? AGENT_CLIENTS.find((entry) => entry.icon === `/acp-icons/${row.runtime?.id}.svg`);
  return client ? { icon: client.icon, ink: row.runtime?.brandInk ?? client.brandInk } : { icon: null, ink: null };
}
