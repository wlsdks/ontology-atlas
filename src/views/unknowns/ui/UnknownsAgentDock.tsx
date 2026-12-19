import type { ComponentProps } from 'react';
import { CircleHelp } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { DESTINATION_ADDRESS } from '@/shared/config/destinations';
import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AcpChatPanel, AgentDockFrame } from '@/widgets/acp-chat-panel';

import type { UnknownsOpeningRequest } from '../model/use-unknowns-agent';

type AcpChatPanelProps = ComponentProps<typeof AcpChatPanel>;

/** The conversation docked beside Unknowns, where the settle and answer turns run and are undone. */
export function UnknownsAgentDock({
  open,
  runtime,
  runtimes,
  onRuntimeChange,
  vaultRoot,
  mcpServers,
  openingRequest,
  batchKeys,
  knownSlugs,
  onClose,
  onTurnStarted,
  onOpeningRequestUnsent,
  onTurnWorkChange,
  onTerminalToolObservation,
  chatWidth,
}: {
  open: boolean;
  runtime: { id: string; label: string };
  runtimes: AcpChatPanelProps['runtimes'];
  onRuntimeChange: (runtimeId: string) => void;
  vaultRoot: string;
  mcpServers: unknown[];
  openingRequest: UnknownsOpeningRequest | null;
  /** The rows the last request names, `slug:line`, so what was sent can be read off the dock. */
  batchKeys: readonly string[];
  knownSlugs: ReadonlySet<string>;
  onClose: () => void;
  onTurnStarted: AcpChatPanelProps['onTurnStarted'];
  onOpeningRequestUnsent: AcpChatPanelProps['onOpeningRequestUnsent'];
  onTurnWorkChange: AcpChatPanelProps['onTurnWorkChange'];
  onTerminalToolObservation: AcpChatPanelProps['onTerminalToolObservation'];
  chatWidth: ComponentProps<typeof AgentDockFrame>['chatWidth'];
}) {
  const t = useTranslations('unknowns');
  return (
    <AgentDockFrame
      open={open}
      onClose={onClose}
      chatWidth={chatWidth}
      frameTestId="unknowns-agent-dock-frame"
      surfaceTestId="unknowns-agent-dock"
      rightDock="unknowns-agent"
      requestKind={openingRequest?.kind}
      eyebrowIcon={<CircleHelp size={ICON_SIZE.sm} aria-hidden className="flex-none text-[color:var(--color-text-quaternary)]" />}
      eyebrowLabel={t('title')}
    >
      {(sessionEnabled) => (
        <div data-unknowns-batch={batchKeys.join(' ')} className="contents">
          <AcpChatPanel
            key={runtime.id}
            keepKey={`unknowns:${vaultRoot}:${runtime.id}`}
            runtimeId={runtime.id}
            runtimeLabel={runtime.label}
            runtimes={runtimes}
            onRuntimeChange={onRuntimeChange}
            vaultRoot={vaultRoot}
            askDoor={DESTINATION_ADDRESS.unverified}
            mcpServers={mcpServers}
            sessionEnabled={sessionEnabled}
            resumeLatest
            putAway={!open}
            openingRequest={openingRequest}
            knownSlugs={knownSlugs}
            onTurnStarted={onTurnStarted}
            onOpeningRequestUnsent={onOpeningRequestUnsent}
            onTurnWorkChange={onTurnWorkChange}
            onTerminalToolObservation={onTerminalToolObservation}
            turnReadOnly={writingTurn}
          />
        </div>
      )}
    </AgentDockFrame>
  );
}

/** Every turn here may write; the conversation's undo covers what it changed. */
const writingTurn = () => false;
