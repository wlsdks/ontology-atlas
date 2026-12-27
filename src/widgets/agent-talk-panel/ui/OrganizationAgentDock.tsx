import type { ComponentProps } from 'react';
import { useTranslations } from 'use-intl';

import type { AppAddress } from '@/shared/lib/navigation/app-address';
import { organizationKeepKey } from '../model/organization-turn/organization-conversation';
import { useDockedConversation } from '../model/app-talk/page-dock';
import type { OrganizationOpeningRequest } from '../model/organization-turn/use-organization-agent';
import { AgentTalkPanel } from './AgentTalkPanel';
import { AgentDockFrame } from './AgentDockFrame';

type AgentTalkPanelProps = ComponentProps<typeof AgentTalkPanel>;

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
  isOutsidePlace,
  onTurnStarted,
  onOpeningRequestUnsent,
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
  runtimes: AgentTalkPanelProps['runtimes'];
  onRuntimeChange: (runtimeId: string) => void;
  vaultRoot: string;
  mcpServers: unknown[];
  openingRequest: OrganizationOpeningRequest | null;
  /** The source files the last request names, so what was sent can be read off the dock. */
  sentSources: readonly string[];
  onClose: () => void;
  isOutsidePlace: AgentTalkPanelProps['isOutsidePlace'];
  onTurnStarted: AgentTalkPanelProps['onTurnStarted'];
  onOpeningRequestUnsent: AgentTalkPanelProps['onOpeningRequestUnsent'];
  onTurnWorkChange: AgentTalkPanelProps['onTurnWorkChange'];
  onTerminalToolObservation: AgentTalkPanelProps['onTerminalToolObservation'];
  /** Set while a turn this screen sent runs; the conversation's own rule otherwise. */
  turnSilenceLimitMs: number | undefined;
  chatWidth: ComponentProps<typeof AgentDockFrame>['chatWidth'];
}) {
  const t = useTranslations('organization');
  const keepKey = organizationKeepKey(vaultRoot, runtime.id);
  const onSessionTold = useDockedConversation(keepKey, vaultRoot);
  return (
    <AgentDockFrame
      open={open}
      onClose={onClose}
      chatWidth={chatWidth}
      frameTestId="organization-agent-dock-frame"
      surfaceTestId="organization-agent-dock"
      rightDock="organization-agent"
      requestKind={openingRequest?.kind}
      about={label ?? t('title')}
      agent={runtime.label}
    >
      {(sessionEnabled) => (
        <div data-organization-sent={sentSources.join('\n')} className="contents">
          <AgentTalkPanel
            key={runtime.id}
            keepKey={keepKey}
            onSessionTold={onSessionTold}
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
            isOutsidePlace={isOutsidePlace}
            onTurnStarted={onTurnStarted}
            onOpeningRequestUnsent={onOpeningRequestUnsent}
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
