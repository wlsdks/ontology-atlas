import { useMemo, type ComponentProps } from 'react';
import { CircleHelp } from 'lucide-react';
import { useTranslations } from 'use-intl';

import { ICON_SIZE } from '@/shared/ui/tokens/icon-size';
import { AcpChatPanel, AgentDockFrame, useUnverifiedDockProps } from '@/widgets/acp-chat-panel';

import type { UnknownsOpeningRequest } from '../model/use-unknowns-agent';

type AcpChatPanelProps = ComponentProps<typeof AcpChatPanel>;
type PageReports = Required<Pick<AcpChatPanelProps, 'onTurnStarted' | 'onTurnWorkChange' | 'onTerminalToolObservation' | 'onTurnEnded'>> & {
  /** `panelGone` when the panel threw with the request still waiting, not when its session refused it. */
  onOpeningRequestUnsent: (nonce: number, panelGone?: true) => void;
};

/**
 * The page's reports with the conversation's own, which follow an answer sent from Needs you; neither
 * takes the other's turn for its own. The conversation hears a turn's end first and at once: the
 * undo store announces the turn's record a moment later.
 */
function useBothReports(conversation: PageReports, page: PageReports): PageReports {
  const { onTurnStarted, onOpeningRequestUnsent, onTurnWorkChange, onTerminalToolObservation, onTurnEnded } = page;
  return useMemo(() => ({
    onTurnStarted: (start) => {
      const ends = [conversation.onTurnStarted(start), onTurnStarted(start)];
      return async (completion) => {
        await Promise.all(ends.map((end) => end?.(completion)));
      };
    },
    onOpeningRequestUnsent: (nonce, panelGone) => {
      conversation.onOpeningRequestUnsent(nonce);
      onOpeningRequestUnsent(nonce, panelGone);
    },
    onTurnWorkChange: (work) => {
      conversation.onTurnWorkChange(work);
      onTurnWorkChange(work);
    },
    onTerminalToolObservation: (event) => {
      conversation.onTerminalToolObservation(event);
      onTerminalToolObservation(event);
    },
    onTurnEnded: (end) => {
      conversation.onTurnEnded(end);
      onTurnEnded(end);
    },
  }), [conversation, onOpeningRequestUnsent, onTerminalToolObservation, onTurnEnded, onTurnStarted, onTurnWorkChange]);
}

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
  onTurnEnded,
  chatWidth,
}: {
  open: boolean;
  runtime: { id: string; label: string };
  runtimes: NonNullable<AcpChatPanelProps['runtimes']>;
  onRuntimeChange: (runtimeId: string) => void;
  vaultRoot: string;
  mcpServers: unknown[];
  openingRequest: UnknownsOpeningRequest | null;
  /** The rows the last request names, `slug:line`, so what was sent can be read off the dock. */
  batchKeys: readonly string[];
  knownSlugs: ReadonlySet<string>;
  onClose: () => void;
  chatWidth: ComponentProps<typeof AgentDockFrame>['chatWidth'];
} & PageReports) {
  const t = useTranslations('unknowns');
  const conversation = useUnverifiedDockProps({ rootPath: vaultRoot, runtime, runtimes, onRuntimeChange, mcpServers, sessionEnabled: false });
  const reports = useBothReports(conversation, { onTurnStarted, onOpeningRequestUnsent, onTurnWorkChange, onTerminalToolObservation, onTurnEnded });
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
            {...conversation}
            {...reports}
            sessionEnabled={sessionEnabled}
            putAway={!open}
            knownSlugs={knownSlugs}
          />
        </div>
      )}
    </AgentDockFrame>
  );
}
