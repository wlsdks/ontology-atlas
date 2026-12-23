import type { ComponentProps } from 'react';
import { Building2 } from 'lucide-react';
import { useTranslations } from 'use-intl';

import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { organizationKeepKey } from '../model/organization-turn/organization-conversation';
import type { OrganizationOpeningRequest } from '../model/organization-turn/use-organization-agent';
import { AcpChatPanel } from './AcpChatPanel';
import { AgentDockFrame } from './AgentDockFrame';

type AcpChatPanelProps = ComponentProps<typeof AcpChatPanel>;

/** The conversation docked beside an organization folder's screens, where their turns run and are undone. */
export function OrganizationAgentDock({
  open,
  runtime,
  runtimes,
  onRuntimeChange,
  vaultRoot,
  mcpServers,
  openingRequest,
  sentSources,
  onClose,
  autoDecide,
  onTurnStarted,
  onOpeningRequestUnsent,
  onTurnActivityChange,
  onTurnWorkChange,
  onTerminalToolObservation,
  turnSilenceLimitMs,
  chatWidth,
  label,
  askDoor,
}: {
  /** The screen the dock stands beside; Organization when absent. */
  label?: string;
  /** The screen the dock stands beside, where a card waiting in its conversation is answered. */
  askDoor: AppAddress;
  open: boolean;
  runtime: { id: string; label: string };
  runtimes: AcpChatPanelProps['runtimes'];
  onRuntimeChange: (runtimeId: string) => void;
  vaultRoot: string;
  mcpServers: unknown[];
  openingRequest: OrganizationOpeningRequest | null;
  /** The source files the last request names, so what was sent can be read off the dock. */
  sentSources: readonly string[];
  onClose: () => void;
  autoDecide: AcpChatPanelProps['autoDecide'];
  onTurnStarted: AcpChatPanelProps['onTurnStarted'];
  onOpeningRequestUnsent: AcpChatPanelProps['onOpeningRequestUnsent'];
  onTurnActivityChange: AcpChatPanelProps['onTurnActivityChange'];
  onTurnWorkChange: AcpChatPanelProps['onTurnWorkChange'];
  onTerminalToolObservation: AcpChatPanelProps['onTerminalToolObservation'];
  /** Set while a turn this screen sent runs; the conversation's own rule otherwise. */
  turnSilenceLimitMs: number | undefined;
  chatWidth: ComponentProps<typeof AgentDockFrame>['chatWidth'];
}) {
  const t = useTranslations('organization');
  return (
    <AgentDockFrame
      open={open}
      onClose={onClose}
      chatWidth={chatWidth}
      frameTestId="organization-agent-dock-frame"
      surfaceTestId="organization-agent-dock"
      rightDock="organization-agent"
      requestKind={openingRequest?.kind}
      eyebrowIcon={<Building2 size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />}
      eyebrowLabel={label ?? t('title')}
    >
      {(sessionEnabled) => (
        <div data-organization-sent={sentSources.join('\n')} className="contents">
          <AcpChatPanel
            key={runtime.id}
            keepKey={organizationKeepKey(vaultRoot, runtime.id)}
            runtimeId={runtime.id}
            runtimeLabel={runtime.label}
            runtimes={runtimes}
            onRuntimeChange={onRuntimeChange}
            vaultRoot={vaultRoot}
            askDoor={askDoor}
            mcpServers={mcpServers}
            sessionEnabled={sessionEnabled}
            resumeLatest
            putAway={!open}
            openingRequest={openingRequest}
            autoDecide={autoDecide}
            onTurnStarted={onTurnStarted}
            onOpeningRequestUnsent={onOpeningRequestUnsent}
            onTurnActivityChange={onTurnActivityChange}
            onTurnWorkChange={onTurnWorkChange}
            onTerminalToolObservation={onTerminalToolObservation}
            turnSilenceLimitMs={turnSilenceLimitMs}
            turnReadOnly={writingTurn}
          />
        </div>
      )}
    </AgentDockFrame>
  );
}

/** Every turn here may write; Atlas judges each write and the conversation's undo covers it. */
const writingTurn = () => false;
